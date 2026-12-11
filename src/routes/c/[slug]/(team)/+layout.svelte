<script lang="ts">
	import { invalidateAll } from '$app/navigation';
	import { page } from '$app/state';
	import { LiveBoard } from '#lib/live.svelte.ts';
	import { setFeed } from '#lib/feed.svelte.ts';
	import { formatClock, endsAtFor } from '#lib/clock.ts';
	import type { FeedMessage } from '#lib/board.ts';
	import type { LayoutProps } from './$types';

	let { data, children }: LayoutProps = $props();
	const base = $derived(`/c/${data.contest.slug}`);

	// One socket for every team page. Built once: later loads only bring fresh tickets.
	// svelte-ignore state_referenced_locally
	const feed = data.feed
		? new LiveBoard<FeedMessage>(
				data.feed.message,
				data.feed.socket,
				`/c/${data.contest.slug}/live?feed=1`
			)
		: null;
	setFeed(feed);
	$effect(() => feed?.start());

	const msg = $derived(feed?.message ?? null);
	const clock = $derived(msg && feed ? feed.ticker.clock(msg.clock) : null);
	const extension = $derived(msg?.team?.extensionMs ?? 0);

	const status = $derived.by(() => {
		if (!clock) return '';
		switch (clock.phase) {
			case 'permanent':
				return '';
			case 'before':
				return `Starts in ${formatClock(clock.startsAt! - clock.now)}`;
			case 'paused':
				return `Paused at ${formatClock(clock.elapsedMs ?? 0)}`;
			case 'over': {
				// A team with an extension keeps going after everyone else stops.
				const end = extension ? endsAtFor(clock, clock.now, extension) : null;
				return end && end > clock.now ? `${formatClock(end - clock.now)} left` : 'Over';
			}
			default: {
				const end = endsAtFor(clock, clock.now, extension);
				return end === null ? '' : `${formatClock(end - clock.now)} left`;
			}
		}
	});

	// Problems appear the moment the contest starts, without a reload. At most every few seconds,
	// in case this device's clock runs a little ahead of the server's.
	let lastReload = 0;
	$effect(() => {
		if (!clock || data.open || !data.team) return;
		if (clock.phase === 'before' || clock.phase === 'permanent') return;
		if (clock.now - lastReload < 3000) return;
		lastReload = clock.now;
		invalidateAll();
	});

	const over = $derived(
		clock?.phase === 'over' &&
			!(extension && (endsAtFor(clock, clock.now, extension) ?? 0) > clock.now)
	);

	// The newest announcement shows as a banner until you close it.
	let dismissed = $state<string | null>(null);
	const seenKey = $derived(`sj:announce:${data.contest.id}`);
	$effect(() => {
		dismissed = localStorage.getItem(seenKey);
	});
	const latest = $derived(msg?.announcements[0] ?? null);
	function dismiss() {
		if (!latest) return;
		localStorage.setItem(seenKey, latest.id);
		dismissed = latest.id;
	}

	// Answers you haven't opened the clarifications page to see.
	let clarSeen = $state(0);
	const clarKey = $derived(`sj:clar-seen:${data.contest.id}`);
	$effect(() => {
		const read = () => (clarSeen = Number(localStorage.getItem(clarKey) ?? 0));
		read();
		addEventListener('sj:clar-seen', read);
		return () => removeEventListener('sj:clar-seen', read);
	});
	const newAnswers = $derived(
		(msg?.team?.clarifications ?? []).filter((c) => (c.answeredAt ?? 0) > clarSeen).length
	);
	const openClars = $derived(msg?.staff?.openClarifications ?? 0);

	const tabs = $derived([
		{ href: base, label: data.team || data.staff ? 'Problems' : 'Contest' },
		...(data.team
			? [
					{ href: `${base}/submissions`, label: 'Submissions' },
					{ href: `${base}/clarifications`, label: 'Clarifications', count: newAnswers }
				]
			: []),
		...(data.role || data.contest.visibility === 'open' || data.canManage
			? [{ href: `${base}/board`, label: 'Scoreboard' }]
			: []),
		...(data.staff ? [{ href: `${base}/judge`, label: 'Judge', count: openClars }] : []),
		...(data.canManage ? [{ href: `${base}/admin`, label: 'Manage' }] : [])
	]);
	const current = (href: string) =>
		href === base
			? page.url.pathname === base || page.url.pathname.startsWith(`${base}/p/`)
			: page.url.pathname.startsWith(href);
</script>

<div class="wrap">
	<header class="contest">
		<div>
			<p class="name"><a href={base}>{data.contest.name}</a></p>
			{#if data.team}
				<p class="dim team">
					{#if data.team.alias}<span class="mono">{data.team.alias}</span> ·{/if}
					{data.team.name}
				</p>
			{/if}
		</div>
		{#if status}
			<p class="clock num" class:dim={!feed?.connected} role="timer">{status}</p>
		{/if}
	</header>

	<nav class="tabs" aria-label="Contest">
		{#each tabs as t (t.href)}
			<a href={t.href} aria-current={current(t.href) ? 'page' : undefined}>
				{t.label}{#if t.count}<span class="count">{t.count}</span>{/if}
			</a>
		{/each}
	</nav>

	{#if data.contest.state === 'closed'}
		<p class="banner">This contest is closed.</p>
	{:else if clock?.phase === 'paused'}
		<p class="banner" role="status">The contest is paused. You can't submit until it resumes.</p>
	{:else if over && data.team}
		<p class="banner" role="status">
			The contest is over. You can still submit and get verdicts, but nothing changes the board.
		</p>
	{/if}
	{#if latest && latest.id !== dismissed && (data.team || data.staff)}
		<div class="banner announce" role="status">
			<p><strong>Announcement:</strong> {latest.body}</p>
			<button class="link-btn" onclick={dismiss}>Close</button>
		</div>
	{/if}

	{@render children()}
</div>

<style>
	.contest {
		display: flex;
		justify-content: space-between;
		align-items: flex-start;
		gap: 1rem;
		flex-wrap: wrap;
	}
	.name {
		margin: 0;
		font-family: var(--font-display);
		font-weight: 700;
		font-size: 1.4rem;
	}
	.name a {
		color: var(--text);
		text-decoration: none;
	}
	.team {
		margin: 0.1rem 0 0;
	}
	.clock {
		margin: 0;
		font-family: var(--font-mono);
		font-size: 1.3rem;
		font-weight: 700;
	}
	.tabs {
		display: flex;
		gap: 0.25rem;
		border-bottom: var(--outline);
		margin: 1rem 0 1.5rem;
		overflow-x: auto;
		/* The current tab overlaps the line by its outline, which would show a scrollbar. */
		scrollbar-width: none;
	}
	.tabs a {
		padding: 0.5rem 0.9rem;
		color: var(--text-dim);
		text-decoration: none;
		font-weight: 600;
		border: var(--outline);
		border-bottom: 0;
		border-color: transparent;
		border-radius: var(--radius) var(--radius) 0 0;
		margin-bottom: -1.5px;
		white-space: nowrap;
	}
	.tabs a[aria-current='page'] {
		color: var(--text);
		background: var(--bg);
		border-color: var(--ink);
		border-bottom: 1.5px solid var(--bg);
	}
	.count {
		display: inline-block;
		margin-left: 0.4rem;
		min-width: 1.3rem;
		padding: 0 0.35rem;
		border-radius: 999px;
		background: var(--sky);
		color: var(--bg);
		font-size: 0.8rem;
		text-align: center;
	}
	.banner {
		padding: 0.6rem 0.9rem;
		border: var(--outline);
		border-radius: var(--radius);
		background: var(--surface-sunk);
		margin: 0 0 1rem;
	}
	.announce {
		display: flex;
		gap: 1rem;
		align-items: flex-start;
		justify-content: space-between;
		background: var(--notice-fill);
	}
	.announce p {
		margin: 0;
		white-space: pre-wrap;
	}
</style>
