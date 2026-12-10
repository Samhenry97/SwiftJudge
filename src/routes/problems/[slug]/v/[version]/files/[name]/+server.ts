import { error } from '@sveltejs/kit';
import { and, eq } from 'drizzle-orm';
import { problemFiles, problems } from '#lib/server/db/schema.ts';
import { getBlob } from '#lib/server/blobs.ts';
import { canReadVersion } from '#lib/server/problems.ts';
import type { RequestHandler } from './$types';

/** Statement images and attachments. */
export const GET: RequestHandler = async (event) => {
	const db = event.locals.db;
	const version = Number(event.params.version);
	const [problem] = await db
		.select()
		.from(problems)
		.where(eq(problems.slug, event.params.slug))
		.limit(1);
	if (!problem || !Number.isInteger(version)) error(404, 'No file here.');
	if (!(await canReadVersion(db, event.locals.viewer, problem, version)))
		error(404, 'No file here.');
	const [file] = await db
		.select()
		.from(problemFiles)
		.where(
			and(
				eq(problemFiles.problemId, problem.id),
				eq(problemFiles.version, version),
				eq(problemFiles.name, event.params.name)
			)
		)
		.limit(1);
	const object = file ? await getBlob(file.hash) : null;
	if (!file || !object) error(404, 'No file here.');
	const image = file.kind === 'image';
	return new Response(object.body, {
		headers: {
			'content-type': image ? file.contentType : 'application/octet-stream',
			'content-disposition': `${image ? 'inline' : 'attachment'}; filename="${file.name.replace(/[^\w.-]+/g, '-')}"`,
			'cache-control': 'private, max-age=3600',
			'x-content-type-options': 'nosniff',
			'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'"
		}
	});
};
