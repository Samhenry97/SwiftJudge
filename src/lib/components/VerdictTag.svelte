<script lang="ts">
	/**
	 * A verdict in plain words with its colour and a mark, so colour is never the only signal. The
	 * code and full name show on hover. With `code`, a compact chip shows the code itself, like
	 * "TLE", for tight columns where the code is the label.
	 */
	import { VERDICT_LABELS, VERDICT_MARKS, VERDICT_NAMES, isVerdict } from '#lib/verdicts.ts';

	let {
		verdict,
		published = true,
		state = 'done',
		code = false
	}: { verdict: string | null; published?: boolean; state?: string; code?: boolean } = $props();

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
	const known = $derived(state === 'done' && isVerdict(verdict) ? verdict : null);
	const label = $derived(
		known
			? VERDICT_LABELS[known]
			: state === 'judging'
				? 'Judging'
				: state === 'queued'
					? 'Waiting'
					: (verdict ?? 'Pending')
	);
	const color = $derived(known ? COLOR[known] : 'var(--verdict-pending)');
	const title = $derived(known ? `${known}: ${VERDICT_NAMES[known]}` : label);
</script>

{#if code && known}
	<span class="verdict code" style:--c={color} title={VERDICT_NAMES[known]}>{known}</span>
{:else}
	<span class="verdict" style:--c={color} {title}>
		{#if known}<span class="mark" aria-hidden="true">{VERDICT_MARKS[known]}</span>{/if}
		{label}{#if known && !published}<span class="held"> · held</span>{/if}
	</span>
{/if}

<style>
	.verdict {
		display: inline-flex;
		align-items: center;
		gap: 0.3rem;
		font-weight: 700;
		font-size: 0.82rem;
		line-height: 1.5;
		color: var(--c);
		border: 1.5px solid var(--c);
		border-radius: 6px;
		padding: 0 0.45rem;
		white-space: nowrap;
	}
	.code {
		min-width: 2.6rem;
		justify-content: center;
		font-variant-numeric: tabular-nums;
		letter-spacing: 0.02em;
	}
	.mark {
		font-size: 0.9em;
	}
	.held {
		font-weight: 500;
	}
</style>
