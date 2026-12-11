<script lang="ts" generics="T extends { value: string; label: string }">
	/**
	 * A dropdown that posts `value` under `name`, like a select, but can show graphics in its
	 * options and, with `searchable`, a box to type into for long lists. The first option is
	 * always "any", with an empty value.
	 */
	import { tick, type Snippet } from 'svelte';

	let {
		options,
		value = '',
		name,
		label,
		anyLabel,
		searchable = false,
		item,
		onchange
	}: {
		options: T[];
		value?: string;
		name: string;
		/** What the dropdown chooses, for screen readers. */
		label: string;
		anyLabel: string;
		searchable?: boolean;
		/** How an option looks, in the list and on the button. Defaults to its label. */
		item?: Snippet<[T]>;
		onchange?: (value: string) => void;
	} = $props();

	const uid = $props.id();
	let open = $state(false);
	let query = $state('');
	let active = $state(0);
	let root: HTMLElement;
	let trigger: HTMLButtonElement;
	let search = $state<HTMLInputElement>();
	let list = $state<HTMLUListElement>();

	const current = $derived(options.find((o) => o.value === value));
	/** "Any" first, then the matches, labels starting with the query ahead of the rest. */
	const shown = $derived.by((): (T | null)[] => {
		const q = query.trim().toLowerCase();
		if (!q) return [null, ...options];
		const starts = (o: T) => Number(!o.label.toLowerCase().startsWith(q));
		return options
			.filter((o) => o.label.toLowerCase().includes(q))
			.sort((a, b) => starts(a) - starts(b));
	});

	async function show() {
		open = true;
		query = '';
		active = Math.max(
			0,
			shown.findIndex((o) => (o?.value ?? '') === value)
		);
		await tick();
		(searchable ? search : list)?.focus();
		scrollToActive();
	}

	function close(refocus = true) {
		open = false;
		if (refocus) trigger.focus();
	}

	async function pick(next: string) {
		close();
		if (next === value) return;
		value = next;
		await tick();
		onchange?.(next);
	}

	async function scrollToActive() {
		await tick();
		document.getElementById(`${uid}-${active}`)?.scrollIntoView({ block: 'nearest' });
	}

	function onkeydown(e: KeyboardEvent) {
		if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
			e.preventDefault();
			const n = shown.length;
			if (n) active = (active + (e.key === 'ArrowDown' ? 1 : n - 1)) % n;
			scrollToActive();
		} else if (e.key === 'Enter' || (e.key === ' ' && !searchable)) {
			e.preventDefault();
			if (active < shown.length) pick(shown[active]?.value ?? '');
		} else if (e.key === 'Escape') {
			e.preventDefault();
			close();
		} else if (e.key === 'Tab') {
			close(false);
		}
	}
</script>

<svelte:window
	onpointerdown={(e) => {
		if (open && !root.contains(e.target as Node)) close(false);
	}}
/>

<div class="picker" bind:this={root}>
	<input type="hidden" {name} {value} />
	<button
		type="button"
		class="trigger"
		aria-haspopup="listbox"
		aria-expanded={open}
		aria-label="{label}: {current?.label ?? anyLabel}"
		bind:this={trigger}
		onclick={() => (open ? close() : show())}
		onkeydown={(e) => {
			if (e.key === 'ArrowDown' && !open) (e.preventDefault(), show());
		}}
	>
		<span class="shown">
			{#if current}{#if item}{@render item(current)}{:else}{current.label}{/if}{:else}
				<span class="dim">{anyLabel}</span>
			{/if}
		</span>
		<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M3 4.5 6 7.5 9 4.5" /></svg>
	</button>
	{#if open}
		<div class="panel">
			{#if searchable}
				<input
					type="search"
					placeholder="Find"
					aria-label="Find {label.toLowerCase()}"
					role="combobox"
					aria-expanded="true"
					aria-controls="{uid}-list"
					aria-activedescendant={shown.length ? `${uid}-${active}` : undefined}
					autocomplete="off"
					bind:this={search}
					bind:value={query}
					oninput={() => (active = 0)}
					{onkeydown}
				/>
			{/if}
			<ul
				id="{uid}-list"
				role="listbox"
				aria-label={label}
				tabindex="-1"
				aria-activedescendant={searchable ? undefined : `${uid}-${active}`}
				bind:this={list}
				{onkeydown}
			>
				{#each shown as o, i (o?.value ?? '')}
					<!-- svelte-ignore a11y_click_events_have_key_events (the list or search box handles keys) -->
					<li
						id="{uid}-{i}"
						role="option"
						aria-selected={(o?.value ?? '') === value}
						aria-label={o?.label ?? anyLabel}
						class:active={i === active}
						class:any={!o}
						onpointermove={() => (active = i)}
						onclick={() => pick(o?.value ?? '')}
					>
						{#if !o}{anyLabel}{:else if item}{@render item(o)}{:else}{o.label}{/if}
					</li>
				{:else}
					<li class="none" role="presentation">Nothing matches.</li>
				{/each}
			</ul>
		</div>
	{/if}
</div>

<style>
	.picker {
		position: relative;
	}
	.trigger {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.6rem;
		width: 100%;
		font: inherit;
		color: var(--text);
		background: var(--surface-sunk);
		border: var(--outline);
		border-radius: var(--radius);
		padding: 0.5rem 0.65rem;
		cursor: pointer;
		white-space: nowrap;
	}
	.shown {
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.trigger svg {
		flex: none;
		width: 0.75rem;
		height: 0.75rem;
		fill: none;
		stroke: currentColor;
		stroke-width: 1.6;
		stroke-linecap: round;
		stroke-linejoin: round;
	}
	.panel {
		position: absolute;
		z-index: 20;
		top: calc(100% + 0.3rem);
		left: 0;
		width: max(100%, 14rem);
		background: var(--surface);
		border: var(--outline);
		border-radius: var(--radius);
		box-shadow: var(--shadow);
		padding: 0.4rem;
	}
	.panel input {
		margin-bottom: 0.4rem;
	}
	ul {
		list-style: none;
		margin: 0;
		padding: 0;
		max-height: 16rem;
		overflow-y: auto;
		scrollbar-width: thin;
	}
	ul:focus {
		outline: none;
	}
	li {
		padding: 0.35rem 0.5rem;
		border-radius: calc(var(--radius) - 3px);
		cursor: pointer;
	}
	li.active {
		background: var(--surface-2);
	}
	ul:focus-visible li.active {
		outline: 2px solid var(--focus);
		outline-offset: -2px;
	}
	li[aria-selected='true'] {
		font-weight: 600;
	}
	li.any,
	li.none {
		color: var(--text-dim);
	}
	li.none {
		cursor: default;
	}
</style>
