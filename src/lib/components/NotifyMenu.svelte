<script lang="ts">
	/** The bell in the contest header: browser notifications and sound (PLAN.md section 8.1). */
	import { afterNavigate } from '$app/navigation';
	import type { Notifier } from '#lib/notifier.svelte.ts';

	let { notifier }: { notifier: Notifier } = $props();

	let open = $state(false);
	let root: HTMLDivElement;
	let button: HTMLButtonElement;

	afterNavigate(() => (open = false));

	const on = $derived(notifier.permission === 'granted' && notifier.prefs.browser);

	function onWindowClick(e: MouseEvent) {
		if (open && !root.contains(e.target as Node)) open = false;
	}

	function onKeydown(e: KeyboardEvent) {
		if (open && e.key === 'Escape') {
			open = false;
			button.focus();
		}
	}
</script>

<svelte:window onclick={onWindowClick} onkeydown={onKeydown} />

<div class="menu" bind:this={root}>
	<button
		bind:this={button}
		class="trigger"
		class:on
		type="button"
		aria-expanded={open}
		aria-controls="notify-menu"
		aria-label="Notification settings"
		onclick={() => (open = !open)}
	>
		<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
			<path
				d="M12 3a6 6 0 0 0-6 6v3.5L4.5 16h15L18 12.5V9a6 6 0 0 0-6-6Z"
				fill={on ? 'currentColor' : 'none'}
				stroke="currentColor"
				stroke-width="2"
				stroke-linejoin="round"
			/>
			<path d="M10 19a2 2 0 0 0 4 0" stroke="currentColor" stroke-width="2" fill="none" />
		</svg>
	</button>
	{#if open}
		<div class="panel" id="notify-menu">
			<p class="head">Notifications</p>
			<p class="dim">Verdicts and other news show in the corner of every contest page.</p>
			{#if notifier.permission === 'unsupported'}
				<p class="dim">
					This browser can't show notifications outside the page. On an iPhone or iPad, add the site
					to your home screen first.
				</p>
			{:else if notifier.permission === 'denied'}
				<p class="dim">
					Your browser blocks notifications from this site. Allow them in the site settings, then
					reload.
				</p>
			{:else if notifier.permission === 'default'}
				<button class="btn small primary" type="button" onclick={() => notifier.enable()}>
					Notify me in other tabs and apps
				</button>
			{:else}
				<label class="check">
					<input
						type="checkbox"
						checked={notifier.prefs.browser}
						onchange={(e) => notifier.setPrefs({ browser: e.currentTarget.checked })}
					/>
					Notify me in other tabs and apps
				</label>
			{/if}
			<label class="check">
				<input
					type="checkbox"
					checked={notifier.prefs.sound}
					onchange={(e) => notifier.setPrefs({ sound: e.currentTarget.checked })}
				/>
				Play a sound
			</label>
		</div>
	{/if}
</div>

<style>
	.menu {
		position: relative;
	}
	.trigger {
		display: grid;
		place-items: center;
		width: 2.25rem;
		height: 2.25rem;
		padding: 0;
		color: var(--text);
		background: var(--surface);
		border: var(--outline);
		border-radius: var(--radius);
		box-shadow: var(--shadow);
		cursor: pointer;
	}
	.trigger:hover {
		background: var(--surface-2);
	}
	.trigger.on {
		color: var(--accent);
	}
	.panel {
		position: absolute;
		top: calc(100% + 0.5rem);
		right: 0;
		z-index: 20;
		display: grid;
		gap: 0.6rem;
		width: 17rem;
		padding: 0.9rem;
		background: var(--surface);
		border: var(--outline);
		border-radius: var(--radius);
		box-shadow: var(--shadow);
	}
	.head {
		margin: 0;
		font-weight: 700;
	}
	.dim {
		margin: 0;
		font-size: 0.9rem;
	}
	.check {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		font-weight: 600;
		cursor: pointer;
	}
</style>
