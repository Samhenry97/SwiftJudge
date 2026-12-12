<script lang="ts">
	import { enhance, type SubmitFunction } from '$app/forms';
	import Scoreboard from '#lib/components/Scoreboard.svelte';
	import { LiveBoard } from '#lib/live.svelte.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	// svelte-ignore state_referenced_locally
	const live = new LiveBoard(data.message, data.socket, `/c/${data.contest.slug}/live`);
	$effect(() => live.start());
	const msg = $derived(live.message);
	const clock = $derived(msg ? live.ticker.clock(msg.clock) : null);

	// svelte-ignore state_referenced_locally
	let revealing = $state(data.revealing);
	// svelte-ignore state_referenced_locally
	let finished = $state(data.unfrozen);
	let error = $state('');
	let busy = $state(false);
	let nextForm = $state<HTMLFormElement>();

	/** Steps go to the room, and the board comes back over the socket, so nothing reloads. */
	const step: SubmitFunction = ({ formData }) => {
		busy = true;
		error = '';
		const which = formData.get('step');
		return async ({ result }) => {
			busy = false;
			if (result.type === 'failure') {
				error = String(result.data?.error ?? 'That step failed.');
				return;
			}
			if (result.type !== 'success') {
				error = 'That step failed. Try again.';
				return;
			}
			if (which === 'start') revealing = true;
			if (which === 'stop') revealing = false;
			if (result.data?.done) {
				revealing = false;
				finished = true;
			}
		};
	};

	function onKey(e: KeyboardEvent) {
		if (!revealing || busy || e.repeat) return;
		const t = e.target;
		if (t instanceof Element && t.closest('input, select, textarea, button, a')) return;
		if (e.key === ' ' || e.key === 'ArrowRight' || e.key === 'Enter') {
			e.preventDefault();
			nextForm?.requestSubmit();
		}
	}

	let stage = $state<HTMLElement>();
	const fullScreen = () => stage?.requestFullscreen?.();
</script>

<svelte:head><title>Reveal · {data.contest.name}</title></svelte:head>
<svelte:window onkeydown={onKey} />

{#if !data.hasFreeze}
	<p class="dim">This contest has no freeze, so its board has nothing to reveal.</p>
{:else if finished}
	<p class="notice" role="status">The board is unfrozen. Everyone sees the final results.</p>
{:else if !data.over}
	<p class="dim">The reveal starts once the contest is over.</p>
{/if}

{#if error}<p class="error" role="alert">{error}</p>{/if}

{#if data.hasFreeze && data.over && !finished}
	<div class="row controls">
		{#if revealing}
			<form method="POST" action="?/step" use:enhance={step} bind:this={nextForm}>
				<input type="hidden" name="step" value="next" />
				<button class="btn primary" disabled={busy}>Show the next result</button>
			</form>
			<span class="dim">Or press space.</span>
			<form method="POST" action="?/step" use:enhance={step}>
				<input type="hidden" name="step" value="stop" />
				<button class="btn" disabled={busy}>Stop and freeze again</button>
			</form>
		{:else}
			<form method="POST" action="?/step" use:enhance={step}>
				<input type="hidden" name="step" value="start" />
				<button class="btn primary" disabled={busy}>Start the reveal</button>
			</form>
			<span class="dim">
				Teams are revealed from the bottom of the board up, one problem at a time. The audience link
				follows along.
			</span>
		{/if}
		<button class="btn" type="button" onclick={fullScreen}>Full screen</button>
	</div>
{/if}

<div class="stage" bind:this={stage}>
	{#if msg && clock}
		<h1>{data.contest.name}</h1>
		<Scoreboard board={msg.board} {clock} large />
	{/if}
</div>

<style>
	.controls {
		gap: 0.75rem;
		flex-wrap: wrap;
		align-items: center;
		margin-bottom: 1.25rem;
	}
	.stage:fullscreen {
		overflow: auto;
		padding: 2rem;
		background: var(--bg);
	}
	.stage h1 {
		margin-top: 0;
	}
</style>
