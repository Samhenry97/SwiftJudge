/** Display helpers shared by pages. */

const dateFmt = new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeStyle: 'short' });

export const formatTime = (ms: number) => dateFmt.format(new Date(ms));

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
