import { standingsCsv } from '#lib/server/exports.ts';
import { slugify } from '#lib/usernames.ts';
import { exportOptions } from '../options.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async (event) => {
	const o = await exportOptions(event);
	const name = [
		o.contest.slug,
		o.division && slugify(o.division),
		o.masked && 'masked',
		'standings'
	]
		.filter(Boolean)
		.join('-');
	return new Response(standingsCsv(o.standings, o.divisionId, o.masked), {
		headers: {
			'content-type': 'text/csv; charset=utf-8',
			'content-disposition': `attachment; filename="${name}.csv"`,
			'cache-control': 'private, no-store'
		}
	});
};
