<script lang="ts">
	import { enhance } from '$app/forms';
	import { goto, invalidateAll } from '$app/navigation';
	import { page } from '$app/state';
	import Logo from '#lib/components/Logo.svelte';
	import ProblemLetter from '#lib/components/ProblemLetter.svelte';
	import ThemeToggle from '#lib/components/ThemeToggle.svelte';
	import UserMenu from '#lib/components/UserMenu.svelte';
	import NotifyMenu from '#lib/components/NotifyMenu.svelte';
	import Toasts from '#lib/components/Toasts.svelte';
	import { Notifier, setNotifier } from '#lib/notifier.svelte.ts';
	import { LiveBoard } from '#lib/live.svelte.ts';
	import { setFeed } from '#lib/feed.svelte.ts';
	import { formatClock, endsAtFor } from '#lib/clock.ts';
	import type { FeedMessage } from '#lib/board.ts';
	import { untrack } from 'svelte';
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

	// The socket and the notifier follow whoever you were when the page loaded. When that changes,
	// as when you join the contest, start over so they follow your team.
	const seat = (d: typeof data) => `${!!d.team}:${d.staff}`;
	// svelte-ignore state_referenced_locally
	const firstSeat = seat(data);
	$effect(() => {
		if (seat(data) !== firstSeat) location.reload();
	});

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

	// Notifications for teams and staff (PLAN.md section 8.1), worked out from the feed.
	// svelte-ignore state_referenced_locally
	const notifier =
		feed && (data.team || data.staff)
			? new Notifier(
					`sj:notes:${data.contest.id}:${data.feed?.message?.team?.id ?? 'staff'}`,
					{
						base,
						// Read when needed: problems arrive once the contest starts.
						get letters() {
							return Object.fromEntries(data.problems.map((p) => [p.id, p.letter]));
						},
						manager: data.canManage
					},
					!!data.team
				)
			: null;
	setNotifier(notifier);
	// The notifier reads and writes its own state (prefs, toasts), so each effect tracks only what
	// it's given. Otherwise an effect can set off itself forever.
	$effect(() => {
		if (notifier) return untrack(() => notifier.start());
	});
	$effect(() => {
		const m = msg;
		if (notifier && m) untrack(() => notifier.feed(m, clock, extension));
	});
	$effect(() => {
		const c = clock;
		const ext = extension;
		if (notifier && c) untrack(() => notifier.tick(c, ext));
	});
	// The offer to turn on browser notifications: after a team submits, or for staff at once.
	const offer = $derived(
		data.team
			? msg?.team?.submissions.some((s) => s.state !== 'done')
				? 'Get notified when your verdict is in, even from another tab.'
				: null
			: data.staff
				? 'Get notified about submissions to review and new questions, even from another tab.'
				: null
	);
	// Clicking a browser notification can move this tab to the page it's about.
	$effect(() => {
		const sw = navigator.serviceWorker;
		if (!sw) return;
		const go = (e: MessageEvent) => {
			const d = e.data as { type?: string; url?: unknown } | null;
			if (d?.type === 'go' && typeof d.url === 'string' && d.url.startsWith(`${base}/`)) {
				goto(d.url);
			}
		};
		sw.addEventListener('message', go);
		return () => sw.removeEventListener('message', go);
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

	// Problems this team has solved. The feed adds solves as they land.
	const solved = $derived(
		new Set([
			...data.solved,
			...(msg?.team?.submissions ?? []).filter((s) => s.verdict === 'AC').map((s) => s.problemId)
		])
	);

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
		...(data.staff || data.role === 'runner'
			? [{ href: `${base}/balloons`, label: 'Balloons' }]
			: []),
		...(data.canManage ? [{ href: `${base}/admin`, label: 'Manage' }] : [])
	]);
	// On a problem page the tabs give way to the letters, so you can move between problems.
	const letter = $derived(page.params.letter ?? null);
	const v = $derived(data.viewer);

	const current = (href: string) =>
		href === base
			? page.url.pathname === base || page.url.pathname.startsWith(`${base}/p/`)
			: page.url.pathname.startsWith(href);
</script>

<header class="bar">
	<div class="wrap row-top">
		<a
			class="home"
			href={v?.kind === 'login' ? base : '/'}
			aria-label={v?.kind === 'login' ? data.contest.name : 'SwiftJudge home'}
		>
			<Logo size={26} />
		</a>
		<div class="who">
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
		<div class="end">
			{#if notifier}<NotifyMenu {notifier} />{/if}
			<ThemeToggle />
			{#if v?.kind === 'account'}
				<UserMenu
					name={v.displayName}
					username={v.username}
					avatar={v.avatar}
					accountLink
					adminLink={v.isAdmin}
				/>
			{:else if v?.kind === 'login'}
				<UserMenu
					name={v.username}
					username={v.username}
					avatar={null}
					accountLink={false}
					detail={v.contestName}
				/>
			{:else}
				<a class="btn small primary sign-in" href="/signin?next={page.url.pathname}">Sign in</a>
			{/if}
		</div>
	</div>
</header>

<div class="wrap">
	{#if data.join}
		<section class="join">
			<div>
				<h1>Join this contest</h1>
				<p>You'll take part as a team of one, under your display name.</p>
			</div>
			<form method="POST" action="{base}?/join" use:enhance class="row">
				{#if data.join.divisions.length}
					<label class="field">
						<span>Division</span>
						<select name="division" required>
							<option value="">Pick one</option>
							{#each data.join.divisions as d (d.id)}<option value={d.id}>{d.name}</option>{/each}
						</select>
					</label>
				{/if}
				<button class="btn primary big">Join</button>
			</form>
			{#if page.form?.error}<p class="error" role="alert">{page.form.error}</p>{/if}
		</section>
	{:else if !data.signedIn && data.contest.visibility === 'open'}
		<section class="join">
			<h1>Join this contest</h1>
			<a class="btn primary big" href="/signin?next={page.url.pathname}">Sign in to join</a>
		</section>
	{/if}
	{#if letter}
		<nav class="letters" aria-label="Problems">
			<a class="all" href={base}>All problems</a>
			{#each data.problems as p (p.id)}
				<a
					href="{base}/p/{p.letter}"
					title={p.title}
					aria-label="{p.letter}: {p.title}{solved.has(p.id) ? ', solved' : ''}"
					aria-current={p.letter === letter ? 'page' : undefined}
				>
					<ProblemLetter letter={p.letter} index={p.index} size="sm" solved={solved.has(p.id)} />
				</a>
			{/each}
		</nav>
	{:else}
		<nav class="tabs" aria-label="Contest">
			{#each tabs as t (t.href)}
				<a href={t.href} aria-current={current(t.href) ? 'page' : undefined}>
					{t.label}{#if t.count}<span class="count">{t.count}</span>{/if}
				</a>
			{/each}
		</nav>
	{/if}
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

{#if notifier}<Toasts {notifier} {offer} />{/if}

<style>
	/* The site header gives way to this one inside a contest. It stays put so the clock does. */
	.bar {
		position: sticky;
		top: 0;
		z-index: 30;
		border-bottom: var(--outline);
		background: var(--surface);
		transition: box-shadow 150ms ease;
		margin-bottom: 1rem;
	}
	:global(:root[data-scrolled]) .bar {
		box-shadow: var(--header-shadow);
	}
	.row-top {
		display: flex;
		align-items: center;
		gap: 1rem;
		min-height: 3.75rem;
	}
	.home {
		display: flex;
		color: var(--accent);
	}
	.who {
		flex: 1;
		min-width: 0;
	}
	.name {
		margin: 0;
		font-family: var(--font-display);
		font-weight: 700;
		font-size: 1.15rem;
		line-height: 1.2;
	}
	.name a {
		color: var(--text);
		text-decoration: none;
	}
	.team {
		margin: 0;
		font-size: 0.85rem;
	}
	.clock {
		margin: 0;
		font-family: var(--font-mono);
		font-size: 1.2rem;
		font-weight: 700;
		white-space: nowrap;
	}
	.end {
		display: flex;
		align-items: center;
		gap: 0.75rem;
	}
	.join {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 1rem 2rem;
		margin: 0.5rem 0 1.5rem;
		padding: 1.5rem 1.75rem;
		border: var(--outline);
		border-radius: var(--radius);
		box-shadow: var(--shadow);
		background: var(--notice-fill);
	}
	.join h1 {
		margin: 0;
		font-family: var(--font-display);
		font-size: clamp(1.8rem, 4vw, 2.6rem);
		font-weight: 800;
		line-height: 1.1;
	}
	.join p {
		margin: 0.4rem 0 0;
	}
	.join form {
		align-items: flex-end;
	}
	.join .field {
		margin: 0;
	}
	.join .error {
		width: 100%;
		margin: 0;
	}
	.big {
		padding: 0.75rem 1.6rem;
		font-size: 1.15rem;
	}
	.letters {
		display: flex;
		align-items: center;
		gap: 0.4rem;
		flex-wrap: wrap;
		margin: 0 0 1.25rem;
	}
	.letters .all {
		margin-right: 0.5rem;
		font-weight: 600;
	}
	.letters a[aria-current='page'] {
		border-radius: 0.6rem;
		outline: 2px solid var(--accent);
		outline-offset: 2px;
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
	@media (max-width: 40rem) {
		.row-top {
			flex-wrap: wrap;
			gap: 0.5rem 0.75rem;
			padding-top: 0.5rem;
			padding-bottom: 0.5rem;
		}
		.clock {
			order: 3;
			width: 100%;
			font-size: 1.05rem;
		}
	}
</style>
