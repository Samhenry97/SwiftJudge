<script lang="ts">
	/** A verdict with its colour and a short label, so colour is never the only signal. */
	import { VERDICT_NAMES, isVerdict } from '#lib/verdicts.ts';

	let {
		verdict,
		published = true,
		state = 'done'
	}: { verdict: string | null; published?: boolean; state?: string } = $props();

	const COLOR: Record<string, string> = {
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
	const label = $derived(
		state !== 'done' ? (state === 'judging' ? 'Judging' : 'Queued') : (verdict ?? 'Pending')
	);
	const color = $derived(state !== 'done' || !verdict ? 'var(--verdict-pending)' : COLOR[verdict]);
	const title = $derived(verdict && isVerdict(verdict) ? VERDICT_NAMES[verdict] : label);
</script>

<span class="verdict" style:--c={color} {title}>
	{label}{#if state === 'done' && verdict && !published}<span class="held"> · held</span>{/if}
</span>

<style>
	.verdict {
		display: inline-block;
		font-family: var(--font-mono);
		font-weight: 700;
		font-size: 0.85rem;
		color: var(--c);
		border: 1.5px solid var(--c);
		border-radius: 6px;
		padding: 0 0.4rem;
		white-space: nowrap;
	}
	.held {
		font-weight: 500;
	}
</style>
