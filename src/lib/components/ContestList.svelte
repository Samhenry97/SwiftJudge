<script lang="ts">
	/**
	 * Rows from `contestList`, grouped under their phase: name and a line of details on the
	 * left. On the right, a tag for your role, your solves as one pill per problem in its letter
	 * colour, your place once it's over, and the time: how soon it starts, how long is left, or the
	 * date. The list comes sorted by phase, so a heading goes in wherever the phase changes.
	 */
	import { onMount } from 'svelte';
	import { ROLE_NAMES } from '#lib/format.ts';
	import { letterColor } from '#lib/letters.ts';
	import type { contestList } from '#lib/server/contests.ts';

	type Row = Awaited<ReturnType<typeof contestList>>['rows'][number];

	let { contests, now }: { contests: Row[]; now: number } = $props();

	const day = new Intl.DateTimeFormat('en', { dateStyle: 'medium' });
	const dayTime = new Intl.DateTimeFormat('en', {
		month: 'short',
		day: 'numeric',
		hour: 'numeric',
		minute: '2-digit'
	});

	/** Past this many problems, pills get too wide and a count takes their place. */
	const MAX_PILLS = 12;

	// The server's time, moved along by the browser's clock so countdowns tick.
	let elapsed = $state(0);
	const clock = $derived(now + elapsed);
	onMount(() => {
		const start = Date.now();
		const id = setInterval(() => (elapsed = Date.now() - start), 15_000);
		return () => clearInterval(id);
	});

	function status(c: Row) {
		if (c.state === 'closed') return 'Closed';
		return {
			permanent: 'Always open',
			before: 'Upcoming',
			running: 'Running',
			paused: 'Paused',
			over: 'Finished'
		}[c.phase];
	}

	/** "5h" or "2h 30m". */
	function length(ms: number) {
		const m = Math.round(ms / 60_000);
		const h = Math.floor(m / 60);
		return [h && `${h}h`, m % 60 && `${m % 60}m`].filter(Boolean).join(' ');
	}

	/** "1h 12m", "5m", or "under a minute", rounding up so a countdown never shows 0m early. */
	function span(ms: number) {
		const m = Math.ceil(ms / 60_000);
		if (m <= 1) return ms < 60_000 ? 'under a minute' : '1m';
		return length(m * 60_000);
	}

	function when(c: Row, at: number) {
		if (c.state === 'closed' || c.phase === 'over') {
			return c.startsAt === null ? '' : day.format(c.startsAt);
		}
		if (c.phase === 'paused') return 'Paused';
		if (c.phase === 'running') {
			return c.endsAt === null ? '' : `${span(Math.max(0, c.endsAt - at))} left`;
		}
		if (c.phase === 'before' && c.startsAt !== null) {
			const ms = c.startsAt - at;
			if (ms <= 0) return 'Starting';
			const days = Math.round(ms / 86_400_000);
			return days >= 2 ? `in ${days} days` : `in ${span(ms)}`;
		}
		return '';
	}

	const ordinal = (n: number) => {
		const s = ['th', 'st', 'nd', 'rd'];
		const v = n % 100;
		return n + (s[(v - 20) % 10] ?? s[v] ?? s[0]);
	};

	const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

	function details(c: Row) {
		const out: string[] = [];
		if (c.problems !== null) out.push(plural(c.problems, 'problem'));
		if (c.joinedCount) out.push(`${c.joinedCount} joined`);
		if (c.divisions) out.push(c.divisions);
		// The exact start, since the right side only says how soon.
		if (c.startsAt !== null && c.state !== 'closed' && c.phase === 'before') {
			out.push(`Starts ${dayTime.format(c.startsAt)}`);
			if (c.durationMs !== null) out.push(length(c.durationMs));
		}
		return out.join(' · ');
	}
</script>

<ul class="contests card">
	{#each contests as c, i (c.id)}
		{@const live = c.state !== 'closed' && c.phase === 'running'}
		{@const solved = c.mine?.problems.filter((p) => p.solved).length ?? 0}
		{@const time = when(c, clock)}
		{#if i === 0 || status(contests[i - 1]) !== status(c)}
			<li class="group" class:now={live}>
				{#if live}<span class="pulse" aria-hidden="true"></span>{/if}
				{status(c)}
			</li>
		{/if}
		<li class="contest" class:live>
			<div class="main">
				<a href="/c/{c.slug}">{c.name}</a>
				{#if details(c)}<span class="dim details">{details(c)}</span>{/if}
			</div>
			<span class="row side">
				{#if c.role}
					<span class="tag mine">{ROLE_NAMES[c.role]}</span>
				{:else if c.joined && !c.mine?.problems.length}
					<span class="tag mine">Joined</span>
				{/if}
				{#if c.mine?.problems.length}
					{@const total = c.mine.problems.length}
					<span class="progress" role="img" aria-label="Solved {solved} of {total}">
						{#if total > MAX_PILLS}
							<span class="count">{solved}/{total}</span>
						{:else}
							{#each c.mine.problems as p (p.letter)}
								<i class:solved={p.solved} style:--c={letterColor(p.index)} title={p.letter}></i>
							{/each}
						{/if}
					</span>
				{/if}
				{#if c.mine?.rank}<span class="rank">{ordinal(c.mine.rank)}</span>{/if}
				{#if time}<span class="when" class:soon={live}>{time}</span>{/if}
			</span>
		</li>
	{/each}
</ul>

<style>
	.contests {
		list-style: none;
		padding: 0;
		margin: 0 0 1rem;
		overflow: hidden;
		/* A long list reads better with a quieter edge than a single panel needs in light mode. */
		border-color: light-dark(#c9c1a8, var(--edge));
		box-shadow: 2px 2px 0 light-dark(#c9c1a8, var(--ink));
	}
	.contests li + li {
		border-top: 1px solid var(--line);
	}
	.group {
		display: flex;
		align-items: center;
		gap: 0.4rem;
		padding: 0.35rem 1.25rem;
		font-size: 0.75rem;
		font-weight: 700;
		letter-spacing: 0.06em;
		text-transform: uppercase;
		color: var(--text-dim);
		background: var(--surface-sunk);
	}
	.group.now {
		color: var(--sky);
	}
	.contest {
		position: relative;
		display: flex;
		justify-content: space-between;
		align-items: center;
		gap: 1rem;
		padding: 0.9rem 1.25rem;
		transition: background 120ms ease;
	}
	.contest:hover {
		background: var(--surface-sunk);
	}
	/* A running contest gets a bar down its left edge. */
	.contest.live::before {
		content: '';
		position: absolute;
		inset: 0 auto 0 0;
		width: 4px;
		background: var(--sky);
	}
	.main {
		display: flex;
		flex-direction: column;
		gap: 0.15rem;
		min-width: 0;
	}
	.contests a {
		font-weight: 700;
		font-family: var(--font-display);
		font-size: 1.1rem;
		color: var(--text);
		text-decoration: none;
	}
	.contests a:hover {
		text-decoration: underline;
	}
	/* The whole row is the link's target. */
	.contests a::after {
		content: '';
		position: absolute;
		inset: 0;
	}
	.details {
		font-size: 0.9rem;
	}
	.side {
		gap: 0.75rem;
		flex-wrap: wrap;
		justify-content: flex-end;
		flex-shrink: 0;
		font-size: 0.9rem;
	}
	/* Solved problems fill in with their letter colour. The rest are outlines. */
	.progress {
		display: flex;
		gap: 3px;
	}
	.progress i {
		width: 0.55rem;
		height: 0.8rem;
		border-radius: 999px;
		box-shadow: inset 0 0 0 1.5px color-mix(in srgb, var(--c) 70%, var(--text-dim));
	}
	.progress i.solved {
		background: var(--c);
		box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--text) 22%, transparent);
	}
	.count,
	.rank,
	.when {
		font-variant-numeric: tabular-nums;
		white-space: nowrap;
	}
	.rank {
		font-weight: 700;
	}
	.when {
		color: var(--text-dim);
	}
	.when.soon {
		color: var(--sky);
		font-weight: 600;
	}
	.mine {
		color: var(--accent);
	}
	.pulse {
		width: 0.45rem;
		height: 0.45rem;
		border-radius: 50%;
		background: currentColor;
		animation: pulse 1.6s ease-in-out infinite;
	}
	@media (max-width: 40rem) {
		.contest {
			flex-direction: column;
			align-items: flex-start;
			gap: 0.5rem;
		}
		.side {
			justify-content: flex-start;
		}
	}
	@keyframes pulse {
		50% {
			opacity: 0.3;
		}
	}
</style>
