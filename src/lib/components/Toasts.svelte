<script lang="ts">
	/**
	 * The notification stack on contest pages (PLAN.md section 8.1), and the one-time offer to
	 * turn on browser notifications, which shows after a team's first submission or on a staff
	 * member's first visit.
	 */
	import type { Notifier } from '#lib/notifier.svelte.ts';
	import { fly } from 'svelte/transition';

	let { notifier, offer }: { notifier: Notifier; offer: string | null } = $props();

	const showOffer = $derived(
		!!offer && notifier.permission === 'default' && !notifier.prefs.promptClosed
	);
</script>

<div class="stack" aria-live="polite">
	{#if showOffer}
		<div class="toast offer" transition:fly={{ y: 16, duration: 200 }}>
			<p class="title">{offer}</p>
			<div class="row">
				<button class="btn small primary" type="button" onclick={() => notifier.enable()}>
					Turn on notifications
				</button>
				<button
					class="link-btn"
					type="button"
					onclick={() => notifier.setPrefs({ promptClosed: true })}
				>
					Not now
				</button>
			</div>
		</div>
	{/if}
	{#each notifier.toasts as t (t.id)}
		<div class="toast {t.tone}" role="status" transition:fly={{ y: 16, duration: 200 }}>
			<div class="text">
				{#if t.href}
					<a class="title" href={t.href} onclick={() => notifier.dismiss(t.id)}>{t.title}</a>
				{:else}
					<p class="title">{t.title}</p>
				{/if}
				{#if t.body}<p class="body">{t.body}</p>{/if}
			</div>
			<button
				class="close"
				type="button"
				aria-label="Close notification"
				onclick={() => notifier.dismiss(t.id)}
			>
				<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
					<path
						d="M4 4l8 8M12 4l-8 8"
						stroke="currentColor"
						stroke-width="2"
						stroke-linecap="round"
					/>
				</svg>
			</button>
		</div>
	{/each}
</div>

<style>
	.stack {
		position: fixed;
		right: 1rem;
		bottom: 1rem;
		z-index: 50;
		display: flex;
		flex-direction: column;
		align-items: flex-end;
		gap: 0.6rem;
		width: min(22rem, calc(100vw - 2rem));
		pointer-events: none;
	}
	.toast {
		display: flex;
		align-items: flex-start;
		gap: 0.75rem;
		width: 100%;
		padding: 0.75rem 0.75rem 0.75rem 0.9rem;
		border: var(--outline);
		border-left: 6px solid var(--tone, var(--sky));
		border-radius: var(--radius);
		box-shadow: var(--shadow);
		background: var(--surface);
		pointer-events: auto;
	}
	.good {
		--tone: var(--verdict-accepted);
	}
	.bad {
		--tone: var(--verdict-wrong);
	}
	.warn {
		--tone: var(--sun);
	}
	.info,
	.offer {
		--tone: var(--sky);
	}
	.offer {
		flex-direction: column;
	}
	.text {
		flex: 1;
		min-width: 0;
	}
	.title {
		display: block;
		margin: 0;
		font-weight: 700;
		color: var(--text);
	}
	a.title {
		text-decoration: none;
	}
	a.title:hover {
		text-decoration: underline;
	}
	.body {
		margin: 0.2rem 0 0;
		color: var(--text-dim);
		font-size: 0.9rem;
		white-space: pre-wrap;
		overflow-wrap: anywhere;
	}
	.row {
		display: flex;
		align-items: center;
		gap: 1rem;
	}
	.close {
		display: grid;
		place-items: center;
		width: 1.6rem;
		height: 1.6rem;
		padding: 0;
		border: 0;
		border-radius: calc(var(--radius) - 3px);
		background: none;
		color: var(--text-dim);
		cursor: pointer;
	}
	.close:hover {
		background: var(--surface-2);
		color: var(--text);
	}
</style>
