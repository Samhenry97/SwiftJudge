<script lang="ts">
	import { enhance } from '$app/forms';
	import { invalidateAll } from '$app/navigation';
	import { formatTime } from '#lib/format.ts';
	import { letterColor } from '#lib/letters.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	// New solves and other runners' claims arrive all the time, so refresh every 10 seconds.
	$effect(() => {
		const t = setInterval(() => {
			if (document.visibilityState === 'visible') invalidateAll();
		}, 10_000);
		return () => clearInterval(t);
	});

	const mine = $derived(data.waiting.filter((b) => b.mine));
	const free = $derived(data.waiting.filter((b) => !b.claimed));
	const others = $derived(data.waiting.filter((b) => b.claimed && !b.mine));
</script>

<svelte:head><title>Balloons · {data.contest.name}</title></svelte:head>

{#snippet who(b: (typeof data.waiting)[number])}
	<span class="balloon" style:background={letterColor(b.index)} aria-hidden="true"></span>
	<span class="letter">{b.letter}</span>
	<span class="team">
		<strong>{b.team}</strong>
		{#if b.realName}<span class="dim">{b.realName}</span>{/if}
	</span>
	<span class="seat">{b.seat ? `Seat ${b.seat}` : 'No seat'}</span>
	{#if b.firstSolve}<span class="tag first">First solve</span>{/if}
{/snippet}

{#snippet button(action: string, id: string, label: string, primary = false)}
	<form method="POST" action="?/{action}" use:enhance>
		<input type="hidden" name="id" value={id} />
		<button class="btn small" class:primary>{label}</button>
	</form>
{/snippet}

{#if form?.error}<p class="error" role="alert">{form.error}</p>{/if}

{#if data.toTakeBack.length}
	<section class="card back">
		<h2>Take these back</h2>
		<p class="dim">A judge changed the verdict after the balloon went out.</p>
		<ul class="list">
			{#each data.toTakeBack as b (b.id)}
				<li>
					{@render who(b)}
					{@render button('takenBack', b.id, 'Taken back', true)}
				</li>
			{/each}
		</ul>
	</section>
{/if}

<h2>Yours</h2>
{#if mine.length}
	<ul class="list">
		{#each mine as b (b.id)}
			<li>
				{@render who(b)}
				{@render button('deliver', b.id, 'Delivered', true)}
				{@render button('release', b.id, 'Hand back')}
			</li>
		{/each}
	</ul>
{:else}
	<p class="dim">Claim a balloon below before you take it out.</p>
{/if}

<h2>Waiting</h2>
{#if free.length}
	<ul class="list">
		{#each free as b (b.id)}
			<li>
				{@render who(b)}
				<span class="dim when">{formatTime(b.createdAt)}</span>
				{@render button('claim', b.id, 'Claim', true)}
			</li>
		{/each}
	</ul>
{:else}
	<p class="dim">
		No balloons waiting.{#if !data.duringFreeze}
			Solves during the freeze get balloons once the board unfreezes.{/if}
	</p>
{/if}

{#if others.length}
	<h2>With other runners</h2>
	<ul class="list">
		{#each others as b (b.id)}
			<li>
				{@render who(b)}
				<span class="dim">{b.claimedByName}</span>
				{@render button('deliver', b.id, 'Delivered')}
			</li>
		{/each}
	</ul>
{/if}

{#if data.delivered.length}
	<h2>Delivered</h2>
	<ul class="list done">
		{#each data.delivered as b (b.id)}
			<li>
				{@render who(b)}
				<span class="dim">
					{b.claimedByName ?? ''}{b.deliveredAt ? ` · ${formatTime(b.deliveredAt)}` : ''}
				</span>
			</li>
		{/each}
	</ul>
{/if}

<style>
	h2 {
		margin-top: 1.75rem;
	}
	.back {
		border-color: var(--verdict-wrong);
	}
	.back h2 {
		margin-top: 0;
	}
	.list {
		list-style: none;
		padding: 0;
		margin: 0;
		display: grid;
		gap: 0.5rem;
	}
	.list li {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.75rem;
		padding: 0.6rem 0.8rem;
		border: var(--outline);
		border-radius: var(--radius);
		background: var(--surface);
	}
	.done li {
		opacity: 0.8;
	}
	.balloon {
		width: 1.4rem;
		height: 1.7rem;
		border-radius: 50% 50% 48% 48% / 55% 55% 45% 45%;
		border: 1.5px solid var(--edge);
		flex: none;
	}
	.letter {
		font-weight: 800;
		font-size: 1.25rem;
		min-width: 1.5rem;
	}
	.team {
		display: flex;
		flex-direction: column;
		min-width: 8rem;
	}
	.seat {
		font-variant-numeric: tabular-nums;
		font-weight: 600;
	}
	.when {
		margin-left: auto;
	}
	.tag.first {
		padding: 0.1rem 0.5rem;
		border-radius: 999px;
		background: color-mix(in srgb, var(--verdict-accepted) 30%, transparent);
		border: 1px solid var(--verdict-accepted);
		font-size: 0.85em;
		font-weight: 600;
	}
</style>
