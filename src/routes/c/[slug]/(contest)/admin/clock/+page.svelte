<script lang="ts">
	import { enhance } from '$app/forms';
	import { formatClock, formatHm } from '#lib/clock.ts';
	import { Ticker } from '#lib/live.svelte.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	const ticker = new Ticker();
	$effect(() => ticker.start());
	$effect(() => ticker.sync(data.clock.now));
	const clock = $derived(ticker.clock(data.clock));

	const pad = (n: number) => String(n).padStart(2, '0');
	/** A datetime-local value in this device's time zone. */
	function localInput(ms: number) {
		const d = new Date(ms);
		return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
	}
	const hm = (ms: number | null) => (ms === null ? '' : formatHm(ms));

	let permanent = $state(false);
	let start = $state('');
	$effect(() => {
		permanent = data.clock.phase === 'permanent' && data.contest.visibility === 'open';
		start = data.clock.startsAt === null ? '' : localInput(data.clock.startsAt);
	});
	// The browser knows the time zone, so it turns the picked time into a timestamp.
	const startsAtMs = $derived(start ? String(new Date(start).getTime()) : '');

	const startText = $derived(
		data.clock.startsAt === null
			? null
			: new Intl.DateTimeFormat(undefined, { dateStyle: 'full', timeStyle: 'short' }).format(
					data.clock.startsAt
				)
	);
	const keep =
		() =>
		async ({ update }: { update: (o?: { reset?: boolean }) => Promise<void> }) =>
			update({ reset: false });
</script>

<svelte:head><title>Clock · {data.contest.name}</title></svelte:head>

{#if form?.error}<p class="error" role="alert">{form.error}</p>{/if}
{#if form?.done}<p class="notice" role="status">{form.done}</p>{/if}

<section class="card status">
	{#if clock.phase === 'permanent'}
		<p class="big">No start time</p>
		<p class="dim">
			{data.contest.visibility === 'open'
				? 'Teams can join and submit at any time.'
				: 'Set a start time so teams can begin.'}
		</p>
	{:else if clock.phase === 'before'}
		<p class="dim">Starts in</p>
		<p class="big num">{formatClock(clock.startsAt! - clock.now)}</p>
	{:else if clock.phase === 'over'}
		<p class="big">Over</p>
	{:else}
		<p class="dim">{clock.phase === 'paused' ? 'Paused at' : 'Contest time'}</p>
		<p class="big num">{formatClock(clock.elapsedMs ?? 0)}</p>
		<p class="dim num">{formatClock(clock.remainingMs ?? 0)} left</p>
	{/if}
	{#if startText}<p>Starts {startText}.</p>{/if}
	{#if clock.freezeAtMs !== null && clock.phase !== 'permanent'}
		<p>
			The board freezes at {formatHm(clock.freezeAtMs)} contest time{#if data.unfrozenAt}, and an
				admin has unfrozen it{/if}.
		</p>
	{/if}
	{#if clock.pauses.length}
		<p class="dim">
			Paused {clock.pauses.length} time{clock.pauses.length === 1 ? '' : 's'}.
		</p>
	{/if}

	<div class="row">
		{#if clock.phase === 'before' || (clock.startsAt === null && data.clock.durationMs !== null)}
			<form method="POST" action="?/startNow" use:enhance={keep}>
				<button class="btn primary">Start now</button>
			</form>
		{/if}
		{#if clock.phase === 'running'}
			<form method="POST" action="?/pause" use:enhance={keep}>
				<button class="btn">Pause</button>
			</form>
		{:else if clock.phase === 'paused'}
			<form method="POST" action="?/resume" use:enhance={keep}>
				<button class="btn primary">Resume</button>
			</form>
		{/if}
		{#if clock.durationMs !== null && clock.phase !== 'permanent'}
			<form method="POST" action="?/extend" class="row" use:enhance={keep}>
				<label class="sr-only" for="extend-minutes">Minutes to add</label>
				<input id="extend-minutes" name="minutes" inputmode="numeric" value="10" size="4" />
				<button class="btn">Add minutes</button>
			</form>
		{/if}
	</div>
</section>

<h2>Times</h2>
<form method="POST" action="?/schedule" class="stack" use:enhance={keep}>
	{#if data.contest.visibility === 'open'}
		<label class="check">
			<input type="checkbox" name="permanent" bind:checked={permanent} />
			No start or end. The contest stays open.
		</label>
	{/if}
	{#if !permanent}
		<div class="grid">
			<label class="field">
				<span>Start</span>
				<input type="datetime-local" bind:value={start} />
				<input type="hidden" name="startsAt" value={startsAtMs} />
			</label>
			<label class="field">
				<span>Length (hours:minutes)</span>
				<input name="duration" placeholder="5:00" value={hm(data.clock.durationMs)} />
			</label>
			<label class="field">
				<span>Freeze the board before the end</span>
				<input
					name="freeze"
					placeholder="No freeze"
					value={data.clock.freezeAtMs === null || data.clock.durationMs === null
						? ''
						: hm(data.clock.durationMs - data.clock.freezeAtMs)}
				/>
				<small>Hours and minutes, like 1:00. Leave it empty for no freeze.</small>
			</label>
		</div>
	{/if}
	<button class="btn primary">Save times</button>
</form>

<h2>Board</h2>
<div class="row">
	{#if clock.freezeAtMs !== null}
		<form method="POST" action="?/unfreeze" use:enhance={keep}>
			<input type="hidden" name="on" value={data.unfrozenAt ? 'false' : 'true'} />
			<button class="btn">{data.unfrozenAt ? 'Freeze again' : 'Unfreeze now'}</button>
		</form>
		{#if !data.unfrozenAt && clock.phase === 'over'}
			<a class="btn" href="/c/{data.contest.slug}/admin/reveal">
				{data.revealing ? 'Back to the reveal' : 'Run the reveal'}
			</a>
		{/if}
	{/if}
	{#if data.maskNames}
		<form method="POST" action="?/names" use:enhance={keep}>
			<input type="hidden" name="on" value={data.namesShownAt ? 'false' : 'true'} />
			<button class="btn">{data.namesShownAt ? 'Hide names again' : 'Show real names'}</button>
		</form>
	{/if}
	<a class="btn" href="/c/{data.contest.slug}/board">Open the board</a>
</div>
{#if clock.freezeAtMs === null && !data.maskNames}
	<p class="dim">Set a freeze time or turn on aliases in Settings to get more controls here.</p>
{/if}

<style>
	.status {
		margin-bottom: 1.5rem;
	}
	.big {
		font-size: 2.25rem;
		font-weight: 700;
		margin: 0;
	}
	.grid {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(14rem, 1fr));
		gap: 1rem;
	}
	.check {
		display: flex;
		gap: 0.5rem;
		align-items: center;
	}
	h2 {
		margin-top: 2rem;
	}
</style>
