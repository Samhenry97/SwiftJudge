<script lang="ts" module>
	export type Status =
		| { solved: true; href: string }
		| { solved: false; href: string; verdict: string | null; state: string };
</script>

<script lang="ts">
	/**
	 * The line under a problem's title: its limits, difficulty and kind, and where you stand on it.
	 * The limits show only an icon and a value, and explain themselves on hover or focus.
	 */
	import DifficultyMeter from '../DifficultyMeter.svelte';
	import VerdictTag from '../VerdictTag.svelte';
	import type { TimeLimitMode } from '#lib/settings.ts';

	type Props = {
		timeMs: number;
		timeMode: TimeLimitMode;
		memoryMb: number;
		kind: 'standard' | 'interactive' | 'testbox';
		difficulty?: number | null;
		/** Where you stand: solved, or your latest verdict. Leave out if you haven't submitted. */
		status?: Status | null;
	};
	let { timeMs, timeMode, memoryMb, kind, difficulty = null, status = null }: Props = $props();

	const KIND = { standard: '', interactive: 'Interactive', testbox: 'Test box' };
	const seconds = $derived(`${+(timeMs / 1000).toFixed(2)}s`);
	const timeTip = $derived(
		timeMode === 'total'
			? `Time limit: ${seconds} of CPU time for all tests together.`
			: `Time limit: ${seconds} of CPU time on each test.`
	);
	const memoryTip = $derived(`Memory limit: ${memoryMb} MB on each test.`);
</script>

<ul class="facts">
	<li class="has-tip" tabindex="0" aria-label={timeTip}>
		<svg viewBox="0 0 16 16" aria-hidden="true">
			<circle cx="8" cy="9" r="5.5" /><path d="M8 6v3l2 1.5M6.5 1.5h3" />
		</svg>
		<strong class="num" aria-hidden="true">{seconds}</strong>
		<span class="tip" role="tooltip" aria-hidden="true">{timeTip}</span>
	</li>
	<li class="has-tip" tabindex="0" aria-label={memoryTip}>
		<svg viewBox="0 0 16 16" aria-hidden="true">
			<rect x="3.5" y="3.5" width="9" height="9" rx="1.5" /><path
				d="M6 1.5v2M10 1.5v2M6 12.5v2M10 12.5v2M1.5 6h2M1.5 10h2M12.5 6h2M12.5 10h2"
			/>
		</svg>
		<strong class="num" aria-hidden="true">{memoryMb} MB</strong>
		<span class="tip" role="tooltip" aria-hidden="true">{memoryTip}</span>
	</li>
	{#if difficulty}<li><DifficultyMeter level={difficulty} /></li>{/if}
	{#if KIND[kind]}<li>{KIND[kind]}</li>{/if}
	{#if status?.solved}
		<li class="solved"><a href={status.href}><span aria-hidden="true">✓</span> Solved</a></li>
	{:else if status}
		<li class="latest">
			<a href={status.href}>Latest <VerdictTag verdict={status.verdict} state={status.state} /></a>
		</li>
	{/if}
</ul>

<style>
	.facts {
		display: flex;
		flex-wrap: wrap;
		gap: 0.4rem 0.5rem;
		list-style: none;
		padding: 0;
		margin: 0 0 1.25rem;
		font-size: 0.92rem;
	}
	.facts li {
		position: relative;
		display: inline-flex;
		align-items: center;
		gap: 0.35rem;
		padding: 0.15rem 0.65rem;
		border: var(--outline-w) solid var(--line);
		border-radius: 999px;
		background: var(--surface);
	}
	.has-tip {
		cursor: help;
	}
	.has-tip:focus-visible {
		outline: 2px solid var(--accent);
		outline-offset: 2px;
	}
	.tip {
		position: absolute;
		top: calc(100% + 0.4rem);
		left: 0;
		z-index: 20;
		width: max-content;
		max-width: 16rem;
		padding: 0.4rem 0.6rem;
		border: var(--outline-w) solid var(--line);
		border-radius: var(--radius);
		background: var(--surface);
		box-shadow: 0 4px 14px rgb(0 0 0 / 0.12);
		font-size: 0.85rem;
		line-height: 1.35;
		color: var(--text);
		opacity: 0;
		visibility: hidden;
		transform: translateY(-2px);
		transition:
			opacity 120ms ease,
			transform 120ms ease,
			visibility 0s linear 120ms;
		pointer-events: none;
	}
	.has-tip:hover .tip,
	.has-tip:focus-visible .tip {
		opacity: 1;
		visibility: visible;
		transform: none;
		transition-delay: 150ms, 150ms, 0s;
	}
	svg {
		width: 0.95em;
		height: 0.95em;
		fill: none;
		stroke: currentColor;
		stroke-width: 1.6;
		stroke-linecap: round;
		stroke-linejoin: round;
		color: var(--text-dim);
	}
	strong {
		font-weight: 650;
	}
	.solved,
	.latest {
		padding: 0;
	}
	.solved a,
	.latest a {
		display: inline-flex;
		align-items: center;
		gap: 0.4rem;
		padding: 0.15rem 0.65rem;
		color: inherit;
		text-decoration: none;
		border-radius: inherit;
	}
	.latest a {
		padding-right: 0.3rem;
	}
	.solved {
		border-color: var(--verdict-accepted);
		color: var(--verdict-accepted);
		font-weight: 700;
	}
	.solved:hover,
	.latest:hover {
		background: var(--surface-2);
	}
</style>
