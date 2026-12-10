import { describe, expect, it } from 'vitest';
import { JobQueue, PRIORITY, jobKey, type Job } from './queue.ts';

const job = (
	id: string,
	at: number,
	priority: number = PRIORITY.submission,
	rejudge: string | null = null
): Job => ({
	key: jobKey(id, rejudge),
	lane: 'judge',
	priority,
	at,
	submissionId: id,
	rejudgeId: rejudge,
	attempts: 0
});

describe('JobQueue', () => {
	it('hands out new submissions before rejudges, oldest first', () => {
		const q = new JobQueue();
		q.add(job('r', 1, PRIORITY.rejudge, 'x'));
		q.add(job('b', 3));
		q.add(job('a', 2));
		expect(q.take('judge', 's0', 0, 1000, 't1')?.submissionId).toBe('a');
		expect(q.take('judge', 's1', 0, 1000, 't2')?.submissionId).toBe('b');
		expect(q.take('judge', 's2', 0, 1000, 't3')?.rejudgeId).toBe('x');
		expect(q.take('judge', 's3', 0, 1000, 't4')).toBeNull();
	});

	it('never gives one job to two slots', () => {
		const q = new JobQueue();
		q.add(job('a', 1));
		expect(q.take('judge', 's0', 0, 1000, 't1')).not.toBeNull();
		expect(q.take('judge', 's1', 10, 1000, 't2')).toBeNull();
	});

	it('requeues a job when its lease runs out, and the old token stops working', () => {
		const q = new JobQueue();
		q.add(job('a', 1));
		q.take('judge', 's0', 0, 1000, 'old');
		expect(q.expire(1000).map((j) => j.submissionId)).toEqual(['a']);
		const again = q.take('judge', 's1', 1001, 1000, 'new');
		expect(again?.attempts).toBe(2);
		expect(q.holds(again!.key, 'old')).toBe(false);
		expect(q.renew(again!.key, 'old', 1002, 1000)).toBe(false);
		expect(q.renew(again!.key, 'new', 1002, 1000)).toBe(true);
	});

	it('gives a job back without counting the attempt', () => {
		const q = new JobQueue();
		q.add(job('a', 1));
		const j = q.take('judge', 's0', 0, 1000, 't')!;
		expect(q.release(j.key, 't', true)).toBe(true);
		expect(q.take('judge', 's1', 1, 1000, 'u')?.attempts).toBe(1);
	});

	it('keeps leases loaded from D1 so a slot still judging can finish', () => {
		const q = new JobQueue();
		q.add(job('a', 1), { token: 'd1', slot: '', expiresAt: 5000 });
		expect(q.take('judge', 's0', 100, 1000, 't')).toBeNull();
		expect(q.holds(jobKey('a'), 'd1')).toBe(true);
	});
});
