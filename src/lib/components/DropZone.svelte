<script lang="ts">
	/**
	 * A file input you can click or drop files onto. It wraps a real `<input type="file">`, so it
	 * posts under `name` with or without JavaScript, and `required` still works. Dropped files go
	 * into the input. `files` mirrors what's chosen, and clears when the form resets.
	 */
	import { onMount } from 'svelte';

	let {
		name,
		label,
		hint,
		accept,
		multiple = false,
		required = false,
		disabled = false,
		compact = false,
		files = $bindable([]),
		input = $bindable(),
		onchange
	}: {
		name?: string;
		/** What to drop, like "Drop zips here". */
		label: string;
		/** A smaller second line, like a size limit. */
		hint?: string;
		accept?: string;
		multiple?: boolean;
		required?: boolean;
		disabled?: boolean;
		/** One line high, for a zone that sits under a text box. */
		compact?: boolean;
		files?: File[];
		input?: HTMLInputElement;
		onchange?: (files: File[]) => void;
	} = $props();

	let over = $state(false);
	let depth = 0;

	function sync() {
		files = [...(input?.files ?? [])];
		onchange?.(files);
	}

	function matches(file: File) {
		if (!accept) return true;
		const lower = file.name.toLowerCase();
		return accept.split(',').some((a) => {
			a = a.trim().toLowerCase();
			if (a.startsWith('.')) return lower.endsWith(a);
			if (a.endsWith('/*')) return file.type.startsWith(a.slice(0, -1));
			return file.type === a;
		});
	}

	function enter(e: DragEvent) {
		if (disabled || !e.dataTransfer?.types.includes('Files')) return;
		e.preventDefault();
		depth++;
		over = true;
	}
	function leave() {
		if (--depth <= 0) {
			depth = 0;
			over = false;
		}
	}
	function drop(e: DragEvent) {
		e.preventDefault();
		depth = 0;
		over = false;
		if (disabled || !input || !e.dataTransfer?.files.length) return;
		let picked = [...e.dataTransfer.files].filter(matches);
		if (!multiple) picked = picked.slice(0, 1);
		if (!picked.length) return;
		const list = new DataTransfer();
		for (const f of picked) list.items.add(f);
		input.files = list.files;
		sync();
	}

	onMount(() => {
		const form = input?.form;
		if (!form) return;
		// Reset clears the input after this event, so read it on the next tick.
		const onReset = () => setTimeout(sync);
		form.addEventListener('reset', onReset);
		return () => form.removeEventListener('reset', onReset);
	});

	const mb = (n: number) =>
		n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1048576).toFixed(1)} MB`;
</script>

<label
	class="drop"
	class:over
	class:compact
	class:chosen={files.length > 0}
	class:disabled
	ondragenter={enter}
	ondragover={(e) => {
		if (!disabled && e.dataTransfer?.types.includes('Files')) e.preventDefault();
	}}
	ondragleave={leave}
	ondrop={drop}
>
	<input
		bind:this={input}
		type="file"
		class="sr-only"
		{name}
		{accept}
		{multiple}
		{required}
		{disabled}
		onchange={sync}
	/>
	<svg class="icon" viewBox="0 0 24 24" aria-hidden="true">
		<path d="M12 16V4m0 0-5 5m5-5 5 5M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3" />
	</svg>
	<span class="text">
		{#if files.length === 1}
			<strong class="mono">{files[0].name}</strong>
			<span class="sub">{mb(files[0].size)} · click or drop to change</span>
		{:else if files.length > 1}
			<strong>{files.length} files</strong>
			<span class="sub">
				{mb(files.reduce((s, f) => s + f.size, 0))} · click or drop to change
			</span>
		{:else}
			<strong>{label}</strong>
			<span class="sub">
				or click to choose{#if hint}. {hint}{/if}
			</span>
		{/if}
	</span>
</label>

<style>
	.drop {
		position: relative;
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 0.85rem;
		padding: 1.4rem 1rem;
		border: 2px dashed var(--line);
		border-radius: var(--radius);
		background: var(--surface-sunk);
		color: var(--text-dim);
		text-align: left;
		cursor: pointer;
		transition:
			border-color 100ms ease,
			background 100ms ease;
	}
	.drop:hover,
	.drop:focus-within {
		border-color: var(--text-dim);
	}
	.drop:focus-within {
		outline: 2px solid var(--focus);
		outline-offset: 2px;
	}
	.over {
		border-color: var(--accent);
		border-style: solid;
		background: var(--notice-fill);
	}
	.chosen {
		border-style: solid;
		border-color: var(--accent);
	}
	.disabled {
		opacity: 0.55;
		cursor: not-allowed;
	}
	.compact {
		justify-content: flex-start;
		padding: 0.5rem 0.75rem;
		gap: 0.6rem;
	}
	/* The browser's "choose a file" bubble points at the input, so keep it near the middle. */
	input {
		left: 50%;
		bottom: 0;
	}
	.icon {
		flex: none;
		width: 1.6rem;
		height: 1.6rem;
		fill: none;
		stroke: currentColor;
		stroke-width: 1.8;
		stroke-linecap: round;
		stroke-linejoin: round;
	}
	.compact .icon {
		width: 1.15rem;
		height: 1.15rem;
	}
	.over .icon,
	.chosen .icon {
		color: var(--accent);
	}
	.text {
		display: grid;
		min-width: 0;
	}
	.compact .text {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		gap: 0 0.5rem;
	}
	strong {
		color: var(--text);
		font-weight: 600;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.compact strong {
		font-size: 0.9rem;
	}
	.sub {
		font-size: 0.85rem;
	}
</style>
