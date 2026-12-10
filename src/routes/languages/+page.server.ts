import { listLanguages } from '#lib/server/languages.ts';
import type { PageServerLoad } from './$types';

/** Public: what each language runs, so teams know exactly what judges their code. */
export const load: PageServerLoad = async (event) => {
	const all = await listLanguages(event.locals.db);
	return {
		languages: all
			.filter((l) => l.enabled)
			.map((l) => ({
				id: l.id,
				name: l.name,
				version: l.version,
				sourceName: l.sourceName,
				compileCmd: l.compileCmd,
				runCmd: l.runCmd,
				timeFactor: l.timeFactor,
				memoryFactor: l.memoryFactor,
				notes: l.notes
			}))
	};
};
