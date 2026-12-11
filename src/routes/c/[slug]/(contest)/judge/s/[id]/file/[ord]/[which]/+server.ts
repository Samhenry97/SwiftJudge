import { error } from '@sveltejs/kit';
import { loadContest } from '#lib/server/auth.ts';
import { blobKey } from '#lib/server/blobs.ts';
import { textFileResponse } from '#lib/server/text-file.ts';
import { testFiles } from '#lib/server/judging/pages.ts';
import { submissions } from '#lib/server/db/schema.ts';
import { and, eq } from 'drizzle-orm';
import type { RequestHandler } from './$types';

/**
 * Files for judges: a test's input, expected answer or the team's output, or the source
 * (ord 0, which "source"). Pass ?offset= to load large files in pieces.
 */
export const GET: RequestHandler = async (event) => {
	const { contest } = await loadContest(event, event.params.slug, ['judge', 'contest_admin']);
	const db = event.locals.db;
	const which = event.params.which;
	const ord = Number(event.params.ord);
	let key: string | null = null;
	if (which === 'source') {
		const [s] = await db
			.select({ hash: submissions.sourceHash })
			.from(submissions)
			.where(and(eq(submissions.id, event.params.id), eq(submissions.contestId, contest.id)));
		key = s ? blobKey(s.hash) : null;
	} else {
		const f = Number.isInteger(ord) ? await testFiles(db, contest.id, event.params.id, ord) : null;
		if (f && which === 'output') key = f.outputKey;
		else if (f && which === 'input' && f.inputHash) key = blobKey(f.inputHash);
		else if (f && which === 'answer' && f.answerHash) key = blobKey(f.answerHash);
	}
	return textFileResponse(key, event.url, `${event.params.id}-${ord}.${which}`);
};
