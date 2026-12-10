import { describe, expect, it } from 'vitest';
import {
	SYSTEM_DEFAULTS,
	parseContestSettings,
	parseProblemSettings,
	resolveSettings,
	settingOrigins
} from './settings.ts';

describe('resolveSettings', () => {
	it('uses system defaults when nothing is set', () => {
		expect(resolveSettings(SYSTEM_DEFAULTS, null, null)).toEqual(SYSTEM_DEFAULTS);
	});

	it('takes the problem over the contest over the system', () => {
		const s = resolveSettings(
			SYSTEM_DEFAULTS,
			{ timeLimitMs: 3000, memoryLimitMb: 512, publish: { WA: 'hold' } },
			{ timeLimitMs: 1000, publish: { TLE: 'hold' } }
		);
		expect(s.timeLimitMs).toBe(1000);
		expect(s.memoryLimitMb).toBe(512);
		expect(s.publish).toEqual({ ...SYSTEM_DEFAULTS.publish, WA: 'hold', TLE: 'hold' });
	});

	it('ignores contest-only keys on a problem', () => {
		const s = resolveSettings(SYSTEM_DEFAULTS, null, { penaltyMinutes: 0, showTags: true });
		expect(s.penaltyMinutes).toBe(20);
		expect(s.showTags).toBe(false);
	});

	it('drops invalid and unknown values', () => {
		const s = resolveSettings(
			SYSTEM_DEFAULTS,
			{ timeLimitMs: -5, bogus: 1, pools: { judge: 500 } },
			null
		);
		expect(s.timeLimitMs).toBe(2000);
		expect(s.pools.judge).toBe(8);
		expect('bogus' in s).toBe(false);
	});
});

describe('parsing', () => {
	it('reports errors', () => {
		const { value, errors } = parseProblemSettings({ timeLimitMs: 0, memoryLimitMb: 128 });
		expect(value).toEqual({ memoryLimitMb: 128 });
		expect(errors).toHaveLength(1);
	});

	it('never counts AC or JE as attempts', () => {
		expect(parseContestSettings({ attemptVerdicts: ['AC', 'WA', 'JE', 'WA'] }).value).toEqual({
			attemptVerdicts: ['WA']
		});
	});
});

describe('settingOrigins', () => {
	it('labels each leaf', () => {
		const o = settingOrigins({ memoryLimitMb: 512 }, { comparison: { floatAbs: 1e-6 } });
		expect(o.timeLimitMs).toBe('system');
		expect(o.memoryLimitMb).toBe('contest');
		expect(o['comparison.floatAbs']).toBe('problem');
		expect(o['comparison.floatRel']).toBe('system');
	});
});
