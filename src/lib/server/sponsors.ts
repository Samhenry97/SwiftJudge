/**
 * Contest sponsors (PLAN.md section 12): a name, a logo and an optional link, in the order the
 * admin sets. They print on the problemset cover and the printed standings, and show on the
 * projector before the contest and once the board is final.
 */
import { and, asc, eq, ne } from 'drizzle-orm';
import type { Db } from './db/index.ts';
import { sponsors } from './db/schema.ts';
import { sha256Hex, ulid } from './ids.ts';
import { logoType } from './image-type.ts';
import { runBatch } from './problems.ts';
import type { SponsorView } from '../sponsor.ts';

export const MAX_SPONSORS = 40;
export const MAX_LOGO_BYTES = 2_000_000;

export type Sponsor = typeof sponsors.$inferSelect;

export const logoUrl = (key: string) => `/${key}`;

export const sponsorView = (s: Sponsor): SponsorView => ({
	name: s.name,
	url: s.url,
	logo: logoUrl(s.logoKey),
	large: s.large
});

export function listSponsors(db: Db, contestId: string) {
	return db
		.select()
		.from(sponsors)
		.where(eq(sponsors.contestId, contestId))
		.orderBy(asc(sponsors.position), asc(sponsors.createdAt));
}

/** A link has to be a plain web address. Returns null for none, or false if it isn't one. */
export function sponsorUrl(raw: string): string | null | false {
	const t = raw.trim();
	if (!t) return null;
	try {
		const u = new URL(/^[a-z][a-z0-9+.-]*:/i.test(t) ? t : `https://${t}`);
		return u.protocol === 'https:' || u.protocol === 'http:' ? u.href : false;
	} catch {
		return false;
	}
}

/** Stores a logo under its hash. Returns the key, or an error message. */
async function storeLogo(
	files: R2Bucket,
	file: File
): Promise<{ key: string } | { error: string }> {
	if (file.size === 0) return { error: 'Choose a logo.' };
	if (file.size > MAX_LOGO_BYTES) return { error: 'Use a logo under 2 MB.' };
	const bytes = new Uint8Array(await file.arrayBuffer());
	const type = logoType(bytes);
	if (!type) return { error: 'Use a PNG, JPEG, GIF, WebP or SVG logo.' };
	const key = `logos/${await sha256Hex(bytes)}`;
	if (!(await files.head(key)))
		await files.put(key, bytes, { httpMetadata: { contentType: type } });
	return { key };
}

/** Deletes a logo once no sponsor in any contest uses it. */
async function dropLogo(db: Db, files: R2Bucket, key: string) {
	const [used] = await db
		.select({ id: sponsors.id })
		.from(sponsors)
		.where(eq(sponsors.logoKey, key))
		.limit(1);
	if (!used) await files.delete(key);
}

export type SponsorInput = { name: string; url: string; large: boolean };

function check(input: SponsorInput): { name: string; url: string | null } | { error: string } {
	const name = input.name.trim();
	if (!name) return { error: "Give the sponsor's name." };
	const url = sponsorUrl(input.url);
	if (url === false) return { error: 'Use a web address like example.com for the link.' };
	return { name, url };
}

export async function addSponsor(
	db: Db,
	files: R2Bucket,
	contestId: string,
	input: SponsorInput,
	logo: File | null
): Promise<{ error: string } | { id: string }> {
	const ok = check(input);
	if ('error' in ok) return ok;
	const list = await listSponsors(db, contestId);
	if (list.length >= MAX_SPONSORS) return { error: `A contest can list ${MAX_SPONSORS} sponsors.` };
	if (!logo) return { error: 'Choose a logo.' };
	const stored = await storeLogo(files, logo);
	if ('error' in stored) return stored;
	const id = ulid();
	await db.insert(sponsors).values({
		id,
		contestId,
		name: ok.name,
		url: ok.url,
		logoKey: stored.key,
		large: input.large,
		position: list.length ? Math.max(...list.map((s) => s.position)) + 1 : 0
	});
	return { id };
}

/** Changes the name, link or size, and the logo if a new one came with it. */
export async function updateSponsor(
	db: Db,
	files: R2Bucket,
	contestId: string,
	id: string,
	input: SponsorInput,
	logo: File | null
): Promise<{ error: string } | { name: string }> {
	const ok = check(input);
	if ('error' in ok) return ok;
	const [old] = await db
		.select()
		.from(sponsors)
		.where(and(eq(sponsors.id, id), eq(sponsors.contestId, contestId)))
		.limit(1);
	if (!old) return { error: 'That sponsor is gone. Reload the page.' };
	let logoKey = old.logoKey;
	if (logo && logo.size > 0) {
		const stored = await storeLogo(files, logo);
		if ('error' in stored) return stored;
		logoKey = stored.key;
	}
	await db
		.update(sponsors)
		.set({ name: ok.name, url: ok.url, large: input.large, logoKey })
		.where(eq(sponsors.id, id));
	if (logoKey !== old.logoKey) await dropLogo(db, files, old.logoKey);
	return { name: ok.name };
}

export async function removeSponsor(db: Db, files: R2Bucket, contestId: string, id: string) {
	const [old] = await db
		.select()
		.from(sponsors)
		.where(and(eq(sponsors.id, id), eq(sponsors.contestId, contestId)))
		.limit(1);
	if (!old) return null;
	await db.delete(sponsors).where(eq(sponsors.id, id));
	await dropLogo(db, files, old.logoKey);
	return old.name;
}

/** Swaps a sponsor with its neighbour, then numbers the list 0, 1, 2 and so on. */
export async function moveSponsor(db: Db, contestId: string, id: string, by: -1 | 1) {
	const list = await listSponsors(db, contestId);
	const i = list.findIndex((s) => s.id === id);
	const j = i + by;
	if (i < 0 || j < 0 || j >= list.length) return;
	[list[i], list[j]] = [list[j], list[i]];
	await runBatch(
		db,
		list.map((s, k) =>
			db
				.update(sponsors)
				.set({ position: k })
				.where(and(eq(sponsors.id, s.id), ne(sponsors.position, k)))
		)
	);
}

/** For a copied contest: the same sponsors and logos. */
export function copySponsors(db: Db, list: Sponsor[], contestId: string) {
	return list.map((s) =>
		db.insert(sponsors).values({
			id: ulid(),
			contestId,
			name: s.name,
			url: s.url,
			logoKey: s.logoKey,
			large: s.large,
			position: s.position
		})
	);
}
