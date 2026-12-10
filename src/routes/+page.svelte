<script lang="ts">
	import { ROLE_NAMES } from '#lib/format.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
</script>

<div class="wrap">
	{#if !data.viewer}
		<section class="intro">
			<h1>Programming contests, judged as you go</h1>
			<p class="lead">
				Teams submit code, judges run it against hidden tests, and the scoreboard updates live. Run
				a contest in a lab or online, for a class or a few hundred teams.
			</p>
			<div class="row">
				<a class="btn primary" href="/signup">Create an account</a>
				<a class="btn" href="/signin">Sign in</a>
			</div>
		</section>
	{/if}

	{#if data.mine.length}
		<h2>Your contests</h2>
		<ul class="contests">
			{#each data.mine as c (c.id)}
				<li class="card">
					<a href="/c/{c.slug}">{c.name}</a>
					<span class="tag">{ROLE_NAMES[c.role as keyof typeof ROLE_NAMES]}</span>
				</li>
			{/each}
		</ul>
	{/if}

	<h2>Open contests</h2>
	{#if data.open.length}
		<ul class="contests">
			{#each data.open as c (c.id)}
				<li class="card">
					<a href="/c/{c.slug}">{c.name}</a>
					{#if c.state === 'closed'}<span class="tag dim">Closed</span>{/if}
				</li>
			{/each}
		</ul>
	{:else}
		<p class="dim">No open contests right now.</p>
	{/if}
</div>

<style>
	.intro {
		max-width: 40rem;
		margin-bottom: 2.5rem;
	}
	.intro h1 {
		font-size: 2.5rem;
	}
	.lead {
		font-size: 1.15rem;
		color: var(--text-dim);
	}
	.contests {
		list-style: none;
		padding: 0;
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(18rem, 1fr));
		gap: 1rem;
	}
	.contests li {
		display: flex;
		justify-content: space-between;
		align-items: center;
		gap: 1rem;
	}
	.contests a {
		font-weight: 700;
		font-family: var(--font-display);
		font-size: 1.1rem;
		color: var(--text);
	}
</style>
