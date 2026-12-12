/** Problemset cover options (PLAN.md section 12), shared by the server and the editor. */
export type Cover = {
	/** Print a cover page at all. */
	show: boolean;
	/** A line under the contest name, like "Regional final, Duke University". */
	subtitle: string;
	/** Markdown under the problem list, for rules or what to do first. */
	instructions: string;
	/** The boxed warning across the cover. Empty for none. */
	banner: string;
	/** Adds a blank page after the cover and starts each problem on a right-hand page. */
	doubleSided: boolean;
};

export const COVER_DEFAULTS: Cover = {
	show: true,
	subtitle: '',
	instructions: '',
	banner: 'Do not open until told to.',
	doubleSided: false
};

export const COVER_LIMITS = { subtitle: 200, instructions: 4000, banner: 120 };

/** The stored options with defaults filled in. Ignores anything malformed. */
export function coverOf(raw: Partial<Cover> | null | undefined): Cover {
	const r = raw ?? {};
	const str = (v: unknown, d: string) => (typeof v === 'string' ? v : d);
	const bool = (v: unknown, d: boolean) => (typeof v === 'boolean' ? v : d);
	return {
		show: bool(r.show, COVER_DEFAULTS.show),
		subtitle: str(r.subtitle, COVER_DEFAULTS.subtitle),
		instructions: str(r.instructions, COVER_DEFAULTS.instructions),
		banner: str(r.banner, COVER_DEFAULTS.banner),
		doubleSided: bool(r.doubleSided, COVER_DEFAULTS.doubleSided)
	};
}
