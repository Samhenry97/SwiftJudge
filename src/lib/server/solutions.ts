/** Solutions kept with a problem, for staff test runs. The source lives in R2 as a blob. */
import { and, asc, eq, inArray } from 'drizzle-orm';
import type { Db } from './db/index.ts';
import { problemSolutions } from './db/schema.ts';
import { ulid } from './ids.ts';
import { chunks } from './problems.ts';

export type Solution = typeof problemSolutions.$inferSelect;

/** A solution ready to insert, with its source already in R2. */
export type NewSolution = {
	name: string;
	languageId: string;
	expected: string;
	sourceHash: string;
	sourceSize: number;
};

export const listSolutions = (db: Db, problemId: string) =>
	db
		.select()
		.from(problemSolutions)
		.where(eq(problemSolutions.problemId, problemId))
		.orderBy(asc(problemSolutions.name));

export const getSolutions = (db: Db, problemId: string, ids: string[]) =>
	ids.length
		? db
				.select()
				.from(problemSolutions)
				.where(and(eq(problemSolutions.problemId, problemId), inArray(problemSolutions.id, ids)))
		: Promise.resolve([] as Solution[]);

/** Insert statements for new solutions. A name already taken replaces that solution. */
export function solutionWrites(
	db: Db,
	problemId: string,
	createdBy: string,
	sols: NewSolution[],
	replaceNames: string[] = []
) {
	const rows = sols.map((s) => ({ ...s, id: ulid(), problemId, createdBy }));
	return [
		...(replaceNames.length
			? [
					db
						.delete(problemSolutions)
						.where(
							and(
								eq(problemSolutions.problemId, problemId),
								inArray(problemSolutions.name, replaceNames)
							)
						)
				]
			: []),
		...chunks(problemSolutions, rows).map((c) => db.insert(problemSolutions).values(c))
	];
}

export const deleteSolution = (db: Db, problemId: string, id: string) =>
	db
		.delete(problemSolutions)
		.where(and(eq(problemSolutions.problemId, problemId), eq(problemSolutions.id, id)));

/** Solution names are plain file names, so they're safe in a package path. */
export function solutionNameError(name: string): string | null {
	if (!name) return 'Give the solution a file name, like solution.py.';
	if (name.length > 100) return 'Use a file name of at most 100 characters.';
	if (!/^[A-Za-z0-9][A-Za-z0-9._-]*\.[A-Za-z0-9]+$/.test(name))
		return 'Use a file name with letters, digits, dots, dashes or underscores, and an extension.';
	return null;
}
