<script lang="ts">
	import Scoreboard from './Scoreboard.svelte';
	import { LiveBoard } from '#lib/live.svelte.ts';
	import { formatClock } from '#lib/clock.ts';
	import SponsorStrip from './SponsorStrip.svelte';
	import type { LiveMessage } from '#lib/board.ts';
	import type { SponsorView } from '#lib/sponsor.ts';

	let {
		title,
		initial,
		socket,
		ticketUrl,
		projector = false,
		theme = 'auto',
		sponsors = []
	}: {
		title: string;
		initial: LiveMessage | null;
		/** The first socket address, with its ticket. */
		socket: string;
		/** Returns `{ socket }` with a fresh ticket, for reconnects. */
		ticketUrl: string;
		projector?: boolean;
		theme?: 'auto' | 'light' | 'dark';
		/** Shown on the projector before the start and once the final board is out. */
		sponsors?: SponsorView[];
	} = $props();

	// svelte-ignore state_referenced_locally
	const live = new LiveBoard(initial, socket, ticketUrl);
	$effect(() => live.start());

	const msg = $derived(live.message);
	const clock = $derived(msg ? live.ticker.clock(msg.clock) : null);
	let judgeView = $state(true);
	let division = $state<string | null>(null);
	const board = $derived(msg ? (msg.judgeBoard && judgeView ? msg.judgeBoard : msg.board) : null);

	const status = $derived.by(() => {
		if (!clock) return '';
		switch (clock.phase) {
			case 'permanent':
				return 'Open';
			case 'before':
				return `Starts in ${formatClock(clock.startsAt! - clock.now)}`;
			case 'paused':
				return `Paused at ${formatClock(clock.elapsedMs ?? 0)}`;
			case 'over':
				return 'Over';
			default:
				return `${formatClock(clock.remainingMs ?? 0)} left`;
		}
	});

	const showSponsors = $derived(
		projector &&
			sponsors.length > 0 &&
			!!clock &&
			!!msg &&
			(clock.phase === 'before' || (clock.phase === 'over' && !msg.board.frozen))
	);

	// The projector scrolls long boards slowly from top to bottom, waits, then starts again.
	let scroller = $state<HTMLElement>();
	$effect(() => {
		if (!projector || !scroller) return;
		const el = scroller;
		if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
		let pause = 120;
		const t = setInterval(() => {
			if (el.scrollHeight <= el.clientHeight + 4) return;
			if (pause > 0) return void pause--;
			if (el.scrollTop + el.clientHeight >= el.scrollHeight - 2) {
				pause = 120;
				setTimeout(() => el.scrollTo({ top: 0, behavior: 'smooth' }), 4000);
				return;
			}
			el.scrollTop += 1;
		}, 40);
		return () => clearInterval(t);
	});
</script>

<div
	class="live"
	class:projector
	style:color-scheme={projector && theme !== 'auto' ? theme : undefined}
	bind:this={scroller}
>
	<header class="head">
		<h1>{title}</h1>
		<p class="clock num" class:dim={!live.connected}>
			{status}
			{#if !live.connected}<span class="sr-only">(reconnecting)</span>{/if}
		</p>
	</header>

	{#if board && clock && msg}
		{#if !projector && (msg.judgeBoard || board.divisions.length > 1)}
			<div class="row controls">
				{#if msg.judgeBoard}
					<div class="seg" role="group" aria-label="Which board">
						<button
							class:on={judgeView}
							aria-pressed={judgeView}
							onclick={() => (judgeView = true)}
						>
							Judge board
						</button>
						<button
							class:on={!judgeView}
							aria-pressed={!judgeView}
							onclick={() => (judgeView = false)}
						>
							Public board
						</button>
					</div>
				{/if}
				{#if board.divisions.length > 1}
					<label class="row">
						<span>Division</span>
						<select bind:value={division}>
							<option value={null}>All</option>
							{#each board.divisions as d (d.id)}<option value={d.id}>{d.name}</option>{/each}
						</select>
					</label>
				{/if}
			</div>
		{/if}
		{#if msg.judgeBoard && judgeView}
			<p class="dim note">Real names and every published verdict. Teams don't see this one.</p>
		{/if}
		<Scoreboard
			{board}
			{clock}
			divisionId={board.divisions.length === 1 ? board.divisions[0].id : division}
			selfTeamId={msg.self?.teamId ?? null}
			selfName={msg.self?.name ?? null}
			large={projector}
		/>
	{:else}
		<p class="dim">The board isn't available right now.</p>
	{/if}
	{#if showSponsors}
		<SponsorStrip {sponsors} large />
	{/if}
</div>

<style>
	.head {
		display: flex;
		justify-content: space-between;
		align-items: baseline;
		gap: 1rem;
		flex-wrap: wrap;
		margin-bottom: 1rem;
	}
	h1 {
		margin: 0;
	}
	.clock {
		font-size: 1.4rem;
		font-weight: 700;
		margin: 0;
	}
	.controls {
		margin-bottom: 0.75rem;
		gap: 1rem;
	}
	.note {
		margin: 0 0 0.75rem;
	}
	.seg {
		display: inline-flex;
		border: var(--outline);
		border-radius: var(--radius);
		overflow: hidden;
	}
	.seg button {
		border: 0;
		background: var(--surface);
		color: var(--text);
		padding: 0.4rem 0.8rem;
		font: inherit;
		font-weight: 600;
		cursor: pointer;
	}
	.seg button + button {
		border-left: var(--outline);
	}
	.seg button.on {
		background: var(--accent-fill);
		color: var(--on-accent);
	}
	.projector {
		position: fixed;
		inset: 0;
		z-index: 100;
		overflow-y: auto;
		background: var(--bg);
		color: var(--text);
		padding: 1.5rem 2rem;
	}
	.projector h1 {
		font-size: 2.6rem;
	}
	.projector .clock {
		font-size: 2.4rem;
	}
</style>
