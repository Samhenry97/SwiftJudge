/** Contest logins (PLAN.md section 2): who can create them, previews, and creating them. */
import { and, eq } from 'drizzle-orm';
import type { Db } from './db/index.ts';
import { contestLogins, teams, type ContestRole } from './db/schema.ts';
import type { Contest, ContestAccess } from './auth.ts';
import { activityRow } from './activity.ts';
import { ulid } from './ids.ts';
import { generatePassword, hashPassword } from './password.ts';
import type { Viewer } from './session.ts';
import { parseCsvRecords } from '../csv.ts';
import {
	checkUsernames,
	fillPattern,
	placeholders,
	slugify,
	type Checked,
	type Row
} from '../usernames.ts';

/** The most logins one request creates, to stay inside D1's per-request query limit. */
export const MAX_BATCH = 300;

/** Which roles this viewer may create logins for in this contest. */
export function creatableRoles(contest: Contest, access: ContestAccess): ContestRole[] {
	const roles: ContestRole[] = [];
	if (access.siteAdmin && contest.visibility === 'private') roles.push('contest_admin');
	if (access.canManage) roles.push('judge', 'runner');
	if (access.canManage && contest.visibility === 'private') roles.push('team');
	return roles;
}

export type LoginRequest = {
	role: ContestRole;
	mode: 'one' | 'pattern' | 'csv';
	username: string;
	pattern: string;
	count: number;
	start: number;
	csv: string;
	column: string;
};

export type PlannedLogin = Checked & { team: { name: string; affiliation: string | null } | null };

/** Work out the usernames a request would create, flagging any problems. Writes nothing. */
export async function planLogins(
	db: Db,
	contestId: string,
	req: LoginRequest
): Promise<{ error: string } | { logins: PlannedLogin[]; columns: string[] }> {
	let rows: Row[] = [];
	let names: string[] = [];
	let columns: string[] = [];

	if (req.mode === 'one') {
		rows = [{}];
		names = [req.username.trim().toLowerCase()];
	} else if (req.mode === 'pattern') {
		if (!Number.isInteger(req.count) || req.count < 1)
			return { error: 'Enter how many logins to make.' };
		if (req.count > MAX_BATCH) return { error: `Make at most ${MAX_BATCH} at a time.` };
		const unknown = placeholders(req.pattern).filter((p) => p !== 'n');
		if (unknown.length) {
			return { error: `Only {n} works without a CSV. Remove {${unknown[0]}}, or paste a CSV.` };
		}
		if (!req.pattern.includes('{n}'))
			return { error: 'Add {n} to the pattern so each username is different.' };
		rows = Array.from({ length: req.count }, () => ({}));
		names = fillPattern(req.pattern, rows, req.start);
	} else {
		const parsed = parseCsvRecords(req.csv);
		columns = parsed.columns;
		rows = parsed.rows;
		if (!rows.length)
			return { error: 'Paste a CSV with a header row and at least one row below it.' };
		if (rows.length > MAX_BATCH) return { error: `Import at most ${MAX_BATCH} rows at a time.` };
		if (req.column) {
			const col = columns.find((c) => c.toLowerCase() === req.column.toLowerCase());
			if (!col) return { error: `The CSV has no column called "${req.column}".` };
			names = rows.map((r) => slugify(r[col]));
		} else {
			const lower = new Set(columns.map((c) => c.toLowerCase()));
			const missing = placeholders(req.pattern).filter((p) => p !== 'n' && !lower.has(p));
			if (missing.length) return { error: `The CSV has no column called "${missing[0]}".` };
			names = fillPattern(req.pattern, rows, req.start);
		}
	}

	const taken = (
		await db
			.select({ username: contestLogins.username })
			.from(contestLogins)
			.where(eq(contestLogins.contestId, contestId))
	).map((r) => r.username);

	const checked = checkUsernames(names, taken);
	return {
		columns,
		logins: checked.map((c, i) => ({
			...c,
			team: req.role === 'team' ? teamFromRow(rows[i], c.username) : null
		}))
	};
}

const pick = (row: Row, ...keys: string[]) => {
	for (const [k, v] of Object.entries(row)) if (keys.includes(k.toLowerCase()) && v) return v;
	return null;
};

function teamFromRow(row: Row, username: string) {
	return {
		name: (pick(row, 'team', 'name', 'team name') ?? username).slice(0, 100),
		affiliation:
			pick(row, 'school', 'affiliation', 'university', 'organization')?.slice(0, 100) ?? null
	};
}

/** Create the logins. Returns each username with its password, which is never shown again. */
export async function createLogins(
	db: Db,
	viewer: Viewer,
	contest: Contest,
	role: ContestRole,
	planned: PlannedLogin[]
): Promise<{ username: string; password: string }[]> {
	const createdBy = viewer.kind === 'account' ? viewer.account.id : viewer.login.id;
	const made: { username: string; password: string }[] = [];
	const statements = [];
	for (const p of planned) {
		const id = ulid();
		const password = generatePassword();
		made.push({ username: p.username, password });
		statements.push(
			db.insert(contestLogins).values({
				id,
				contestId: contest.id,
				role,
				username: p.username,
				passwordHash: await hashPassword(password),
				createdBy
			})
		);
		if (role === 'team' && p.team) {
			statements.push(
				db.insert(teams).values({
					id: ulid(),
					contestId: contest.id,
					contestLoginId: id,
					name: p.team.name,
					affiliation: p.team.affiliation
				})
			);
		}
	}
	statements.push(
		activityRow(db, viewer, {
			contestId: contest.id,
			action: 'login.created',
			target: made.length === 1 ? made[0].username : `${made.length} ${role} logins`,
			details: { role, usernames: made.map((m) => m.username) }
		})
	);
	const [first, ...rest] = statements;
	await db.batch([first, ...rest]);
	return made;
}

export async function findLogin(db: Db, contestId: string, loginId: string) {
	const [login] = await db
		.select()
		.from(contestLogins)
		.where(and(eq(contestLogins.contestId, contestId), eq(contestLogins.id, loginId)))
		.limit(1);
	return login ?? null;
}
