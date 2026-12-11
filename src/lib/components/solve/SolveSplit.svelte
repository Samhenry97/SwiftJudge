<script lang="ts">
	/**
	 * A problem page's two sides, the statement and the place you write code, with a divider you can
	 * drag. The split is saved in this browser. Arrow keys move the divider, and a double click
	 * puts it back. On narrow screens the sides stack and the divider goes away.
	 */
	import { onMount, type Snippet } from 'svelte';

	let { problem, work }: { problem: Snippet; work: Snippet } = $props();

	const KEY = 'sj:split';
	const DEFAULT = 0.42;
	const MIN = 0.25;
	const MAX = 0.7;

	let split = $state(DEFAULT);
	let dragging = $state(false);
	let box: HTMLDivElement;

	const clamp = (x: number) => Math.min(MAX, Math.max(MIN, x));

	onMount(() => {
		const saved = Number(localStorage.getItem(KEY));
		if (saved) split = clamp(saved);
	});

	const save = () => localStorage.setItem(KEY, split.toFixed(3));

	function down(e: PointerEvent) {
		if (e.button !== 0) return;
		(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
		dragging = true;
		e.preventDefault();
	}
	function move(e: PointerEvent) {
		if (!dragging) return;
		const r = box.getBoundingClientRect();
		split = clamp((e.clientX - r.left) / r.width);
	}
	function up() {
		if (!dragging) return;
		dragging = false;
		save();
	}
	function key(e: KeyboardEvent) {
		const step = e.shiftKey ? 0.1 : 0.02;
		if (e.key === 'ArrowLeft') split = clamp(split - step);
		else if (e.key === 'ArrowRight') split = clamp(split + step);
		else if (e.key === 'Home') split = MIN;
		else if (e.key === 'End') split = MAX;
		else return;
		e.preventDefault();
		save();
	}
	function reset() {
		split = DEFAULT;
		localStorage.removeItem(KEY);
	}
</script>

<div class="solve-layout" class:dragging bind:this={box} style:--split="{split * 100}%">
	<article class="problem">{@render problem()}</article>
	<!-- A focusable separator with a value is ARIA's window splitter pattern, which Svelte's lint
	treats as non-interactive. -->
	<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
	<div
		class="divider"
		role="separator"
		aria-orientation="vertical"
		aria-label="Resize the statement and the editor"
		aria-valuemin={MIN * 100}
		aria-valuemax={MAX * 100}
		aria-valuenow={Math.round(split * 100)}
		tabindex="0"
		title="Drag to resize. Double-click to reset."
		onpointerdown={down}
		onpointermove={move}
		onpointerup={up}
		onpointercancel={up}
		onkeydown={key}
		ondblclick={reset}
	>
		<span class="grip" aria-hidden="true"></span>
	</div>
	<aside class="work">{@render work()}</aside>
</div>

<style>
	.solve-layout {
		display: grid;
		grid-template-columns: minmax(18rem, var(--split)) 1.5rem minmax(22rem, 1fr);
		align-items: stretch;
	}
	.problem,
	.work {
		min-width: 0;
	}
	.dragging {
		user-select: none;
		cursor: col-resize;
	}
	.divider {
		position: relative;
		cursor: col-resize;
		touch-action: none;
		border-radius: var(--radius);
	}
	/* The line itself. */
	.divider::before {
		content: '';
		position: absolute;
		inset: 0 auto 0 50%;
		width: 1.5px;
		transform: translateX(-50%);
		background: var(--line);
		transition: background 120ms ease;
	}
	.divider:hover::before,
	.dragging .divider::before,
	.divider:focus-visible::before {
		background: var(--accent);
		width: 3px;
	}
	/* A handle that stays in view while the page scrolls. */
	.grip {
		position: sticky;
		top: 40vh;
		display: block;
		width: 0.6rem;
		height: 2.5rem;
		margin: 3rem auto 0;
		border: var(--outline);
		border-radius: 999px;
		background: var(--surface);
	}
	.divider:hover .grip,
	.dragging .grip {
		background: var(--accent-fill);
	}
	@media (max-width: 60rem) {
		.solve-layout {
			grid-template-columns: minmax(0, 1fr);
			gap: 2rem;
		}
		.divider {
			display: none;
		}
	}
</style>
