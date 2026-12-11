/** URLs for a problem's files. Safe to import in the browser. */
export const fileUrl = (slug: string, version: number, name: string) =>
	`/problems/${slug}/v/${version}/files/${encodeURIComponent(name)}`;

export const testUrl = (
	slug: string,
	version: number,
	ord: number,
	which: 'in' | 'ans' | 'interaction'
) => `/problems/${slug}/v/${version}/tests/${ord}/${which}`;

export const packageUrl = (slug: string, version: number) =>
	`/problems/${slug}/v/${version}/package`;
