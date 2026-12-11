<script lang="ts" module>
	import type { JudgeProgress } from '#lib/progress.ts';

	/** What a contest page knows from the feed socket. */
	export type LiveState = {
		state: 'queued' | 'judging' | 'done';
		verdict: string | null;
		progress: JudgeProgress | null;
		/** Whether the feed socket is open. While it isn't, the card polls like practice does. */
		connected: boolean;
	};
</script>

<script lang="ts">
	/**
	 * The result of the submission you just sent: a bar that fills as the judge works, then the
	 * verdict in plain words. The bar never shows how many tests there are.
	 *
	 * Practice pages poll `statusUrl`. Contest pages pass `live` from the feed socket for progress,
	 * and poll slowly as a backstop, or at practice speed while the socket is down.
	 */
	import { onMount } from 'svelte';
	import { fly } from 'svelte/transition';
	import { backOut } from 'svelte/easing';
	import { BarPacer, type SubmissionStatus } from '#lib/progress.ts';
	import {
		VERDICT_LABELS,
		VERDICT_MARKS,
		isVerdict,
		verdictLine,
		type Verdict
	} from '#lib/verdicts.ts';

	type Props = {
		id: string;
		statusUrl: string;
		href: string;
		live?: LiveState | null;
		afterContest?: boolean;
		/** Runs once the verdict shows. */
		ondone?: () => void;
	};
	let { id, statusUrl, href, live = null, afterContest = false, ondone }: Props = $props();

	let status = $state<SubmissionStatus | null>(null);
	let pos = $state(0);
	let settled = $state(false);
	let pacer = new BarPacer();
	let seenSteps = 0;

	// Kept after the verdict arrives, while the bar finishes.
	let lastProgress = $state<JudgeProgress | null>(null);
	const progress = $derived(live?.progress ?? status?.progress ?? lastProgress);
	$effect(() => {
		const p = live?.progress ?? status?.progress;
		if (p) lastProgress = p;
	});
	// The further along of the feed and the last poll. Progress can beat the feed's own "judging"
	// by a second.
	const STAGES = ['queued', 'judging', 'done'] as const;
	const stage = $derived.by(() => {
		const a = STAGES.indexOf(live?.state ?? 'queued');
		const b = STAGES.indexOf(status?.state ?? 'queued');
		const s = STAGES[Math.max(a, b)];
		return s === 'queued' && progress ? 'judging' : s;
	});
	/** The verdict, once the owner may see it and the detail has loaded. */
	const final = $derived.by(() => {
		if (stage !== 'done' || !status || status.state !== 'done') return null;
		return isVerdict(status.verdict) ? status.verdict : null;
	});

	/** Fetches the status. False if it failed, for example offline or signed out meanwhile. */
	async function load() {
		try {
			const r = await fetch(statusUrl, {
				headers: { accept: 'application/json' },
				redirect: 'manual'
			});
			if (!r.ok) return false;
			status = (await r.json()) as SubmissionStatus;
			return true;
		} catch {
			return false;
		}
	}

	// Practice, or a contest page whose feed socket is down: check every 400 ms while judging, less
	// often while waiting for a judge. With the socket up, check every few seconds in case a
	// message goes missing.
	onMount(() => {
		let stop = false;
		let timer: ReturnType<typeof setTimeout>;
		const tick = async () => {
			await load();
			if (stop || status?.state === 'done') return;
			const wait = live?.connected ? 5000 : status?.state === 'judging' ? 400 : 1000;
			timer = setTimeout(tick, wait);
		};
		tick();
		return () => {
			stop = true;
			clearTimeout(timer);
		};
	});

	// Contest: the feed says when it's done. Then fetch the detail, trying again until it comes.
	const verdictIn = $derived(live?.state === 'done');
	$effect(() => {
		if (!verdictIn) return;
		let stop = false;
		let tries = 0;
		let timer: ReturnType<typeof setTimeout>;
		const have = () => status?.state === 'done';
		const tick = async () => {
			if (stop || have()) return;
			const ok = await load();
			if ((!ok || !have()) && ++tries < 30) timer = setTimeout(tick, 1000);
		};
		tick();
		return () => {
			stop = true;
			clearTimeout(timer);
		};
	});

	// Feed progress into the bar. A job that went back to the queue starts over.
	$effect(() => {
		const p = progress;
		if (!p) return;
		if (p.steps.length < seenSteps) pacer = new BarPacer();
		seenSteps = p.steps.length;
		pacer.update(p, performance.now());
	});

	$effect(() => {
		if (final) pacer.finish(performance.now());
	});

	// One frame loop for the life of the card. It stops once the verdict shows.
	onMount(() => {
		let raf = 0;
		const frame = () => {
			const now = performance.now();
			pos = pacer.at(now);
			if (final && (final === 'CE' || pacer.settled(now))) {
				settled = true;
				ondone?.();
				return;
			}
			raf = requestAnimationFrame(frame);
		};
		raf = requestAnimationFrame(frame);
		return () => cancelAnimationFrame(raf);
	});

	const phase = $derived(
		stage === 'queued'
			? 'Waiting for a judge'
			: !progress || progress.phase === 'compiling'
				? stage === 'done'
					? 'Checking results'
					: 'Compiling'
				: pos >= 0.999
					? 'Checking results'
					: 'Running tests'
	);
	const shown = $derived(settled && final ? final : null);
	// Waiting or compiling, with no amount to show yet. Never once the verdict shows.
	const busy = $derived(
		!shown && (stage === 'queued' || !progress || progress.phase === 'compiling')
	);

	const COLORS: Record<Verdict, string> = {
		AC: 'var(--verdict-accepted)',
		WA: 'var(--verdict-wrong)',
		PE: 'var(--verdict-presentation)',
		TLE: 'var(--verdict-time)',
		MLE: 'var(--verdict-runtime)',
		OLE: 'var(--verdict-runtime)',
		RE: 'var(--verdict-runtime)',
		CE: 'var(--verdict-compile)',
		JE: 'var(--danger)'
	};
	const color = $derived(shown ? COLORS[shown] : 'var(--verdict-pending)');
</script>

<section
	class="result card"
	class:done={!!shown}
	class:accepted={shown === 'AC'}
	style:--c={color}
	aria-live="polite"
	data-id={id}
>
	{#if shown}
		<div class="verdict" in:fly={{ y: 8, duration: 320, easing: backOut }}>
			<span class="mark" aria-hidden="true">
				{#if shown === 'AC'}
					<svg viewBox="0 0 24 24" width="22" height="22">
						<path d="M5 12.5l4.5 4.5L19 7.5" />
					</svg>
				{:else}
					{VERDICT_MARKS[shown]}
				{/if}
			</span>
			<div>
				<h3>{VERDICT_LABELS[shown]}</h3>
				<p>
					{verdictLine(shown, {
						failedAt: status?.failedAt ?? null,
						timeMs: status?.timeMs ?? null,
						memoryKb: status?.memoryKb ?? null
					})}
				</p>
			</div>
		</div>
	{:else}
		<div class="phase">
			<span>{phase}</span>
			{#if !busy}<span class="num dim">{Math.floor(pos * 100)}%</span>{/if}
		</div>
	{/if}

	{#if shown !== 'CE'}
		<div
			class="track"
			class:busy
			role="progressbar"
			aria-label="Judging"
			aria-valuemin="0"
			aria-valuemax="100"
			aria-valuenow={busy ? undefined : Math.floor(pos * 100)}
		>
			<div class="fill" class:active={!shown && !busy} style:width="{pos * 100}%"></div>
		</div>
	{/if}

	<p class="links">
		<a {href}>See the submission</a>
		{#if afterContest}<span class="dim">
				It came in after the contest, so it won't change the board.
			</span>{/if}
	</p>
</section>

<style>
	.result {
		margin-top: 1rem;
		padding: 1rem 1.1rem;
		border-color: var(--edge);
		transition:
			box-shadow 300ms ease,
			transform 300ms ease;
	}
	.result.done {
		box-shadow: 3px 3px 0 var(--c);
	}
	.result.accepted {
		animation: pop 420ms cubic-bezier(0.3, 1.6, 0.5, 1);
	}
	@keyframes pop {
		0% {
			transform: scale(1);
		}
		40% {
			transform: scale(1.025);
		}
		100% {
			transform: scale(1);
		}
	}
	.phase {
		display: flex;
		justify-content: space-between;
		font-weight: 600;
		margin-bottom: 0.5rem;
	}
	.track {
		position: relative;
		height: 0.75rem;
		border: var(--outline);
		border-radius: 999px;
		background: var(--surface-sunk);
		overflow: hidden;
	}
	.fill {
		height: 100%;
		background: var(--c);
		border-radius: 999px;
		transition: background-color 400ms ease;
	}
	/* Moving stripes while tests run. */
	.fill.active {
		background-image: repeating-linear-gradient(
			-45deg,
			transparent 0 0.4rem,
			color-mix(in srgb, white 22%, transparent) 0.4rem 0.8rem
		);
		background-size: 1.13rem 100%;
		animation: stripes 700ms linear infinite;
	}
	@keyframes stripes {
		to {
			background-position: 1.13rem 0;
		}
	}
	/* Waiting or compiling: no amount to show yet, so a block sweeps across. */
	.track.busy::after {
		content: '';
		position: absolute;
		inset: 0 auto 0 0;
		width: 30%;
		border-radius: 999px;
		background: color-mix(in srgb, var(--verdict-pending) 55%, transparent);
		animation: sweep 1.3s ease-in-out infinite;
	}
	@keyframes sweep {
		from {
			transform: translateX(-100%);
		}
		to {
			transform: translateX(340%);
		}
	}
	.verdict {
		display: flex;
		gap: 0.8rem;
		align-items: flex-start;
		margin-bottom: 0.75rem;
	}
	.verdict h3 {
		margin: 0.1rem 0 0.15rem;
		font-size: 1.35rem;
		color: var(--c);
	}
	.verdict p {
		margin: 0;
	}
	.mark {
		flex: none;
		display: grid;
		place-items: center;
		width: 2.2rem;
		height: 2.2rem;
		border-radius: 50%;
		border: var(--outline);
		background: var(--c);
		color: light-dark(white, var(--teal-950));
		font-weight: 800;
		font-size: 1.1rem;
	}
	.mark svg {
		fill: none;
		stroke: currentColor;
		stroke-width: 3;
		stroke-linecap: round;
		stroke-linejoin: round;
	}
	.mark path {
		stroke-dasharray: 22;
		stroke-dashoffset: 22;
		animation: draw 380ms 120ms ease-out forwards;
	}
	@keyframes draw {
		to {
			stroke-dashoffset: 0;
		}
	}
	.links {
		display: flex;
		gap: 0.75rem;
		flex-wrap: wrap;
		margin: 0.75rem 0 0;
		font-size: 0.9rem;
	}
</style>
