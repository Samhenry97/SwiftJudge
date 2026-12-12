/**
 * Problemset PDFs (PLAN.md section 12). An admin locks the problemset when the problems are
 * ready. Browser Rendering prints `problemsetHtml` to a PDF, which goes to R2 with the problem
 * versions it shows. Each division with its own problems gets its own PDF. Editing a problem
 * after that marks the PDF out of date until someone locks it again.
 *
 * The HTML stands alone: images are inlined, and KaTeX and the fonts come from a public CDN,
 * because the renderer can't sign in to the site or reach a dev server.
 */
import katex from 'katex';
import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm';
import type { Db } from './db/index.ts';
import {
	contestProblems,
	divisions,
	problemFiles,
	problemTests,
	problemVersions,
	problemsetLocks
} from './db/schema.ts';
import type { Contest } from './auth.ts';
import { blobKey } from './blob-key.ts';
import { renderStatement } from './statement.ts';
import { sha256Hex, ulid } from './ids.ts';
import { listSponsors, type Sponsor } from './sponsors.ts';
import { resolveSettings, SYSTEM_DEFAULTS } from '../settings.ts';
import { parseInteraction } from '../components/solve/interaction.ts';
import { coverOf, type Cover } from '../cover.ts';
import { finishProblemset } from './pdf-pages.ts';

/** Samples longer than this print as "too long to show". */
const SAMPLE_PRINT_BYTES = 8 * 1024;
/**
 * A sample with more lines than this can't fit on one page with room to spare, so it may break
 * across pages (between lines, with its header repeated). Shorter ones always stay whole.
 */
const SAMPLE_KEEP_LINES = 40;

const lineCount = (text: string | null) => (text === null ? 1 : text.split('\n').length);

/** Side by side, each column fits about this many characters of 9pt mono before it wraps. */
const SIDE_BY_SIDE_CHARS = 44;
/** Stacked at full width, lines fit about this many characters, and wider ones print smaller. */
const FULL_WIDTH_CHARS = 92;
const widest = (text: string | null) =>
	text === null ? 0 : Math.max(...text.split('\n').map((l) => l.length));

type Locked = (typeof problemsetLocks.$inferSelect)['versions'];

export type ProblemsetPart = {
	/** Null for the problemset with every problem, when the contest has no divisions. */
	divisionId: string | null;
	name: string | null;
	problems: Locked;
};

/**
 * The problemsets a contest prints: one per division, or one for everyone when it has no
 * divisions. Each lists its problems in letter order with the versions the contest uses now.
 */
export async function problemsetParts(db: Db, contestId: string): Promise<ProblemsetPart[]> {
	const [divs, probs] = await Promise.all([
		db
			.select({ id: divisions.id, name: divisions.name })
			.from(divisions)
			.where(eq(divisions.contestId, contestId))
			.orderBy(asc(divisions.name)),
		db
			.select({
				problemId: contestProblems.problemId,
				letter: contestProblems.letter,
				version: contestProblems.version,
				divisions: contestProblems.divisions,
				updatedAt: problemVersions.updatedAt
			})
			.from(contestProblems)
			.innerJoin(
				problemVersions,
				and(
					eq(problemVersions.problemId, contestProblems.problemId),
					eq(problemVersions.version, contestProblems.version)
				)
			)
			.where(eq(contestProblems.contestId, contestId))
			.orderBy(sql`length(${contestProblems.letter})`, asc(contestProblems.letter))
	]);
	const shape = (list: typeof probs) =>
		list.map(({ problemId, letter, version, updatedAt }) => ({
			problemId,
			letter,
			version,
			updatedAt
		}));
	if (!divs.length) return [{ divisionId: null, name: null, problems: shape(probs) }];
	return divs.map((d) => ({
		divisionId: d.id,
		name: d.name,
		problems: shape(probs.filter((p) => !p.divisions || p.divisions.includes(d.id)))
	}));
}

/** What changed since a lock, as letters with a word each, or nothing if the PDF is current. */
export function staleness(locked: Locked, now: Locked): string[] {
	const out: string[] = [];
	const before = new Map(locked.map((p) => [p.problemId, p]));
	const after = new Map(now.map((p) => [p.problemId, p]));
	for (const p of now) {
		const b = before.get(p.problemId);
		if (!b) out.push(`${p.letter} added`);
		else if (b.version !== p.version || b.updatedAt !== p.updatedAt)
			out.push(`${p.letter} changed`);
		else if (b.letter !== p.letter) out.push(`${b.letter} is now ${p.letter}`);
	}
	for (const b of locked) if (!after.has(b.problemId)) out.push(`${b.letter} removed`);
	return out;
}

/** The newest lock for each part of a contest's problemset. */
export async function latestLocks(db: Db, contestId: string) {
	const rows = await db
		.select()
		.from(problemsetLocks)
		.where(eq(problemsetLocks.contestId, contestId))
		.orderBy(desc(problemsetLocks.lockedAt));
	const out = new Map<string | null, (typeof rows)[number]>();
	for (const r of rows) if (!out.has(r.divisionId)) out.set(r.divisionId, r);
	return out;
}

const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

function base64(bytes: Uint8Array): string {
	let s = '';
	for (let i = 0; i < bytes.length; i += 0x8000) {
		s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
	}
	return btoa(s);
}

const seconds = (ms: number) => {
	const s = ms / 1000;
	return `${Number.isInteger(s) ? s : s.toFixed(1)} second${s === 1 ? '' : 's'}`;
};

async function blobText(files: R2Bucket, hash: string, size: number) {
	if (size > SAMPLE_PRINT_BYTES) return null;
	const o = await files.get(blobKey(hash));
	return o ? o.text() : null;
}

const pre = (text: string | null) =>
	text === null
		? '<p class="long">Too long to print. See the problem page.</p>'
		: `<pre>${escapeHtml(text)}</pre>`;

/** One problem's page: title, limits, statement and samples. */
async function problemPage(
	db: Db,
	files: R2Bucket,
	contest: Contest,
	p: Locked[number]
): Promise<string> {
	const [[v], fileRows, tests] = await Promise.all([
		db
			.select({
				title: problemVersions.title,
				statementMd: problemVersions.statementMd,
				kind: problemVersions.kind,
				settings: problemVersions.settings
			})
			.from(problemVersions)
			.where(
				and(eq(problemVersions.problemId, p.problemId), eq(problemVersions.version, p.version))
			),
		db
			.select()
			.from(problemFiles)
			.where(
				and(
					eq(problemFiles.problemId, p.problemId),
					eq(problemFiles.version, p.version),
					eq(problemFiles.kind, 'image')
				)
			),
		db
			.select()
			.from(problemTests)
			.where(
				and(
					eq(problemTests.problemId, p.problemId),
					eq(problemTests.version, p.version),
					eq(problemTests.isSample, true)
				)
			)
			.orderBy(asc(problemTests.ord))
	]);
	if (!v) return '';
	const images = new Map<string, string>();
	await Promise.all(
		fileRows.map(async (f) => {
			const o = await files.get(blobKey(f.hash));
			if (o) {
				const data = base64(new Uint8Array(await o.arrayBuffer()));
				images.set(f.name, `data:${f.contentType};base64,${data}`);
			}
		})
	);
	// The problem title is the page's top heading, which gives the PDF one bookmark per problem,
	// so headings inside the statement start a level down.
	const statement = renderStatement(v.statementMd, (name) => images.get(name) ?? null).replace(
		/<(\/?)h1\b/g,
		'<$1h2'
	);
	const s = resolveSettings(SYSTEM_DEFAULTS, contest.settings, v.settings);
	const samples = await Promise.all(
		tests.map(async (t, i) => {
			const n = tests.length > 1 ? ` ${i + 1}` : '';
			if (v.kind === 'interactive' && t.interactionHash) {
				const o = await files.get(blobKey(t.interactionHash));
				const chunks = o ? parseInteraction(await o.text()) : [];
				const lines = chunks
					.map(
						(c) =>
							`<tr><td class="who">${c.from === 'i' ? 'Judge' : 'You'}</td><td><pre>${escapeHtml(c.text.replace(/\n$/, ''))}</pre></td></tr>`
					)
					.join('');
				const long = chunks.length > SAMPLE_KEEP_LINES ? ' long-sample' : '';
				return `<div class="sample${long}"><table class="talk"><thead><tr><th colspan="2">Sample interaction${n}</th></tr></thead><tbody>${lines}</tbody></table></div>`;
			}
			const [input, answer] = await Promise.all([
				blobText(files, t.inputHash, t.inputSize),
				blobText(files, t.answerHash, t.answerSize)
			]);
			const long =
				Math.max(lineCount(input), lineCount(answer)) > SAMPLE_KEEP_LINES ? ' long-sample' : '';
			const width = Math.max(widest(input), widest(answer));
			if (width <= SIDE_BY_SIDE_CHARS)
				return `<div class="sample${long}"><table class="io"><thead><tr><th>Sample input${n}</th><th>Sample output${n}</th></tr></thead><tbody><tr><td>${pre(input)}</td><td>${pre(answer)}</td></tr></tbody></table></div>`;
			// Wide lines would wrap in half a page, which ruins grids and pictures, so the input
			// and output go one above the other.
			const small = width > FULL_WIDTH_CHARS ? ' small' : '';
			const part = (label: string, text: string | null) =>
				`<table class="io"><thead><tr><th>${label}${n}</th></tr></thead><tbody><tr><td>${pre(text)}</td></tr></tbody></table>`;
			return `<div class="sample stacked${long}${small}">${part('Sample input', input)}${part('Sample output', answer)}</div>`;
		})
	);
	const limits = [
		`Time limit: ${seconds(s.timeLimitMs)}${s.timeLimitMode === 'total' ? ' for all tests together' : ''}`,
		`Memory limit: ${s.memoryLimitMb} MB`,
		...(v.kind === 'interactive' ? ['Interactive'] : []),
		...(s.points !== 1 ? [`${s.points} points`] : [])
	];
	return `<section class="problem">
<div class="head"><header><h1><span class="letter">${escapeHtml(p.letter)}</span> ${escapeHtml(v.title)}</h1></header>
<p class="limits">${limits.map(escapeHtml).join(' · ')}</p></div>
<div class="statement">${statement}</div>
${samples.join('\n')}
</section>`;
}

/** What the cover prints, hashed, so changing it marks a locked PDF out of date. */
export async function coverHash(contest: Contest, list: Sponsor[]): Promise<string> {
	const sponsorsPart = list.map((s) => [s.name, s.logoKey, s.large]);
	return (await sha256Hex(JSON.stringify([coverOf(contest.cover), sponsorsPart]))).slice(0, 32);
}

async function logoData(files: R2Bucket, key: string): Promise<string | null> {
	const o = await files.get(key);
	if (!o) return null;
	const type = o.httpMetadata?.contentType ?? 'image/png';
	return `data:${type};base64,${base64(new Uint8Array(await o.arrayBuffer()))}`;
}

async function coverPage(
	db: Db,
	files: R2Bucket,
	contest: Contest,
	part: ProblemsetPart,
	cover: Cover,
	list: Sponsor[]
) {
	const titles = await titlesOf(db, part.problems);
	const when =
		contest.startsAt === null
			? ''
			: new Intl.DateTimeFormat('en-US', { dateStyle: 'long', timeZone: 'UTC' }).format(
					contest.startsAt
				);
	const logos = await Promise.all(list.map((s) => logoData(files, s.logoKey)));
	const sponsorHtml = list.length
		? `<footer class="sponsors"><p class="label">Sponsored by</p><ul>${list
				.map((s, i) =>
					logos[i]
						? `<li class="${s.large ? 'large' : ''}"><img src="${logos[i]}" alt="${escapeHtml(s.name)}"></li>`
						: `<li class="${s.large ? 'large' : ''}"><span class="name">${escapeHtml(s.name)}</span></li>`
				)
				.join('')}</ul></footer>`
		: '';
	const instructions = cover.instructions.trim()
		? `<div class="instructions">${renderStatement(cover.instructions, () => null)}</div>`
		: '';
	return `<section class="cover">
<h1>${escapeHtml(contest.name)}</h1>
${cover.subtitle.trim() ? `<p class="subtitle">${escapeHtml(cover.subtitle.trim())}</p>` : ''}
${part.name ? `<p class="division">${escapeHtml(part.name)}</p>` : ''}
${when ? `<p class="when">${escapeHtml(when)}</p>` : ''}
<ol class="toc">${part.problems
		.map(
			(p) =>
				`<li><span class="letter">${escapeHtml(p.letter)}</span>${escapeHtml(titles.get(p.problemId) ?? '')}</li>`
		)
		.join('')}</ol>
${instructions}
${cover.banner.trim() ? `<p class="banner">${escapeHtml(cover.banner.trim())}</p>` : ''}
${sponsorHtml}
</section>`;
}

/**
 * The whole problemset as one HTML page, ready to print. `grey` shows it the way a black and
 * white printer would, to check the logos before locking.
 */
export async function problemsetHtml(
	db: Db,
	files: R2Bucket,
	contest: Contest,
	part: ProblemsetPart,
	opts: { grey?: boolean } = {}
): Promise<string> {
	const cover = coverOf(contest.cover);
	const list = cover.show ? await listSponsors(db, contest.id) : [];
	const pages = [];
	for (const p of part.problems) pages.push(await problemPage(db, files, contest, p));
	const front = cover.show ? await coverPage(db, files, contest, part, cover, list) : '';
	const cdn = 'https://cdn.jsdelivr.net/npm';
	const classes = opts.grey ? 'grey' : '';
	return `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<title>${escapeHtml(contest.name)}${part.name ? `: ${escapeHtml(part.name)}` : ''}</title>
<link rel="stylesheet" href="${cdn}/katex@${katex.version}/dist/katex.min.css">
<link rel="stylesheet" href="${cdn}/@fontsource-variable/inter@5/index.css">
<link rel="stylesheet" href="${cdn}/@fontsource-variable/jetbrains-mono@5/index.css">
<link rel="stylesheet" href="${cdn}/@fontsource-variable/bricolage-grotesque@5/index.css">
<style>${CSS}</style>
</head><body class="${classes}">
${front}
${pages.join('\n')}
</body></html>`;
}

async function titlesOf(db: Db, list: Locked) {
	if (!list.length) return new Map<string, string>();
	const rows = await db
		.select({
			problemId: problemVersions.problemId,
			version: problemVersions.version,
			title: problemVersions.title
		})
		.from(problemVersions)
		.where(
			inArray(
				problemVersions.problemId,
				list.map((p) => p.problemId)
			)
		);
	const want = new Map(list.map((p) => [p.problemId, p.version]));
	return new Map(
		rows.filter((r) => want.get(r.problemId) === r.version).map((r) => [r.problemId, r.title])
	);
}

/** Prints a part with Browser Rendering, saves the PDF to R2 and records the lock. */
export async function lockProblemset(
	db: Db,
	env: Env,
	contest: Contest,
	part: ProblemsetPart,
	by: { id: string; name: string }
): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
	if (!part.problems.length)
		return { ok: false, error: 'Add problems before you lock the problemset.' };
	// `pnpm dev` doesn't pass the Browser Rendering binding through, so only the deployed site prints.
	if (!env.BROWSER) {
		return {
			ok: false,
			error: 'PDFs only print on the live site. Use Preview to check the pages.'
		};
	}
	const [html, hash] = await Promise.all([
		problemsetHtml(db, env.FILES, contest, part),
		listSponsors(db, contest.id).then((l) => coverHash(contest, l))
	]);
	let res: Response;
	try {
		res = await env.BROWSER.quickAction('pdf', {
			html,
			gotoOptions: { waitUntil: 'networkidle0', timeout: 60_000 },
			// Only the inlined page and the CDN's styles and fonts.
			allowRequestPattern: ['^data:', '^https://cdn\\.jsdelivr\\.net/'],
			pdfOptions: {
				format: 'letter',
				printBackground: true,
				preferCSSPageSize: true,
				displayHeaderFooter: true,
				// One bookmark per heading. finishProblemset reads it to find where problems start.
				outline: true,
				headerTemplate: '<span></span>',
				footerTemplate: `<div style="width:100%;font-size:8px;color:#555;padding:0 0.6in;display:flex;justify-content:space-between;font-family:sans-serif"><span>${escapeHtml(contest.name)}</span></div>`,
				margin: { top: '0.6in', bottom: '0.7in', left: '0.7in', right: '0.7in' },
				timeout: 60_000
			}
		});
	} catch (e) {
		console.error('problemset pdf failed', e);
		return { ok: false, error: "The PDF couldn't be made. Try again in a minute." };
	}
	if (!res.ok) {
		console.error('problemset pdf failed', res.status, await res.text().catch(() => ''));
		return { ok: false, error: "The PDF couldn't be made. Try again in a minute." };
	}
	let pdf: Uint8Array;
	try {
		pdf = await finishProblemset(new Uint8Array(await res.arrayBuffer()), {
			problems: part.problems.length,
			duplex: coverOf(contest.cover).doubleSided
		});
	} catch (e) {
		console.error('problemset pdf finishing failed', e);
		return { ok: false, error: "The PDF couldn't be made. Try again in a minute." };
	}
	const id = ulid();
	const key = `problemsets/${contest.id}/${id}.pdf`;
	await env.FILES.put(key, pdf, { httpMetadata: { contentType: 'application/pdf' } });
	await db.insert(problemsetLocks).values({
		id,
		contestId: contest.id,
		divisionId: part.divisionId,
		pdfKey: key,
		pdfSize: pdf.byteLength,
		versions: part.problems,
		coverHash: hash,
		lockedBy: by.id,
		lockedByName: by.name
	});
	return { ok: true, id };
}

const CSS = `
@page { size: letter; margin: 0.6in 0.7in 0.7in; }
:root { color-scheme: light; }
* { box-sizing: border-box; }
body { margin: 0; color: #10262c; font: 10.5pt/1.5 'Inter Variable', system-ui, sans-serif; }
h1, h2, h3 { font-family: 'Bricolage Grotesque Variable', 'Inter Variable', sans-serif; line-height: 1.2; }
pre, code { font-family: 'JetBrains Mono Variable', ui-monospace, monospace; font-size: 9pt; }
pre { margin: 0; white-space: pre-wrap; overflow-wrap: anywhere; }
.cover { min-height: 9.5in; display: flex; flex-direction: column; }
.cover h1 { font-size: 30pt; margin: 0.6in 0 6pt; }
.cover .subtitle { font-size: 14pt; margin: 0 0 4pt; }
.cover .division { font-size: 16pt; font-weight: 600; margin: 0; }
.cover .when { color: #4b5f63; margin: 4pt 0 0; }
.toc { list-style: none; padding: 0; margin: 24pt 0 16pt; font-size: 13pt; }
.toc li { padding: 4pt 0; border-bottom: 1px solid #d8d1bd; }
.toc .letter { display: inline-block; width: 2em; font-weight: 700; }
.instructions { font-size: 10pt; }
.instructions > :first-child { margin-top: 0; }
.banner { margin: auto 0 0; padding: 12pt 16pt; border: 2.5pt solid #10262c; text-align: center;
	font: 700 20pt/1.25 'Bricolage Grotesque Variable', 'Inter Variable', sans-serif; text-transform: none; }
.sponsors { margin-top: 18pt; }
.sponsors .label { margin: 0 0 8pt; text-align: center; font-size: 9pt; color: #4b5f63; text-transform: uppercase; letter-spacing: 0.08em; }
.sponsors ul { list-style: none; margin: 0; padding: 0; display: flex; flex-wrap: wrap; justify-content: center; align-items: center; gap: 14pt 26pt; }
.sponsors li img { display: block; max-height: 0.55in; max-width: 1.6in; object-fit: contain; }
.sponsors li.large img { max-height: 0.95in; max-width: 2.8in; }
.sponsors li.large { flex-basis: 100%; display: flex; justify-content: center; }
.sponsors .name { font-weight: 600; font-size: 12pt; }
.grey { filter: grayscale(1); }
.problem { break-before: page; }
.problem .head { break-after: avoid; }
.problem header { border-bottom: 1.5pt solid #10262c; padding-bottom: 4pt; }
.problem h1 { font-size: 18pt; margin: 0; }
.problem h1 .letter { font-size: 22pt; margin-right: 6pt; }
.limits { color: #4b5f63; font-size: 9pt; margin: 4pt 0 12pt; }

/* Breaking pages so they read well: no heading at the foot of a page, no paragraph split down
to a line or two, and pictures, formulas, tables, list items and code kept whole. */
p, li { orphans: 3; widows: 3; }
h1, h2, h3, h4, h5, h6 { break-after: avoid; }
.statement h2 + *, .statement h3 + *, .statement h4 + * { break-before: avoid; }
.statement img, .statement figure, .statement pre, .statement table, .statement blockquote,
.math-block, .katex-display, .statement li { break-inside: avoid; }
.statement img { display: block; max-width: 100%; max-height: 4.5in; margin: 8pt auto; object-fit: contain; }
.statement table { border-collapse: collapse; }
.statement th, .statement td { border: 1px solid #b9b39f; padding: 2pt 6pt; }
.statement h2, .statement h3 { font-size: 12.5pt; margin: 14pt 0 4pt; }
.math-block { margin: 8pt 0; }

/* Samples stay whole and next to the text before them when they fit on a page. A long one
breaks between lines, and its header row repeats on the next page. */
.sample { break-inside: avoid; margin-top: 12pt; }
.sample.long-sample { break-inside: auto; }
.sample thead { display: table-header-group; }
.sample tr, .sample pre { break-inside: avoid; }
.sample.long-sample tr, .sample.long-sample td, .sample.long-sample pre { break-inside: auto; }
.io { width: 100%; border-collapse: collapse; table-layout: fixed; }
.io th, .talk th { text-align: left; font-size: 9pt; padding: 3pt 6pt; background: #efeadb; border: 1px solid #b9b39f; }
.io td { vertical-align: top; padding: 5pt 6pt; border: 1px solid #b9b39f; }
.stacked .io + .io { margin-top: 6pt; }
.sample.small pre { font-size: 7.5pt; }
.talk { width: 100%; border-collapse: collapse; }
.talk td { padding: 1pt 6pt; vertical-align: top; border-bottom: 1px solid #efeadb; }
.talk .who { width: 4em; font-size: 8.5pt; color: #4b5f63; }
.long { font-style: italic; color: #4b5f63; margin: 0; }
`;

/**
 * Whether a contest's current printed problemset has this problem version, so the editor can
 * warn that changing it in place puts the PDF out of date.
 */
export async function printedIn(db: Db, problemId: string, version: number): Promise<boolean> {
	const using = await db
		.select({ contestId: contestProblems.contestId })
		.from(contestProblems)
		.where(and(eq(contestProblems.problemId, problemId), eq(contestProblems.version, version)));
	for (const c of using) {
		const locks = await latestLocks(db, c.contestId);
		const has = [...locks.values()].some((l) =>
			l.versions.some((p) => p.problemId === problemId && p.version === version)
		);
		if (has) return true;
	}
	return false;
}
