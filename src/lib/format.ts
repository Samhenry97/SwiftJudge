/** Display helpers shared by pages. */

const dateFmt = new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeStyle: 'short' });

export const formatTime = (ms: number) => dateFmt.format(new Date(ms));

/** "under a minute", "12 min", "3 h 5 min": how long since `then`. */
export function formatSince(then: number, now: number): string {
	const min = Math.floor((now - then) / 60_000);
	if (min < 1) return 'under a minute';
	if (min < 60) return `${min} min`;
	const h = Math.floor(min / 60);
	return min % 60 ? `${h} h ${min % 60} min` : `${h} h`;
}

/** "Firefox on macOS" from a user agent string. */
export function deviceName(ua: string | null): string {
	if (!ua) return 'Unknown device';
	const browser = /Edg\//.test(ua)
		? 'Edge'
		: /Firefox\//.test(ua)
			? 'Firefox'
			: /Chrome\//.test(ua)
				? 'Chrome'
				: /Safari\//.test(ua)
					? 'Safari'
					: 'Browser';
	const os = /iPhone|iPad/.test(ua)
		? 'iOS'
		: /Android/.test(ua)
			? 'Android'
			: /Mac OS X/.test(ua)
				? 'macOS'
				: /Windows/.test(ua)
					? 'Windows'
					: /CrOS/.test(ua)
						? 'ChromeOS'
						: /Linux/.test(ua)
							? 'Linux'
							: 'an unknown system';
	return `${browser} on ${os}`;
}

export const ROLE_NAMES = {
	contest_admin: 'Contest admin',
	judge: 'Judge',
	runner: 'Runner',
	team: 'Team'
} as const;
