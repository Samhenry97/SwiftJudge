<script lang="ts">
	import type { SponsorView } from '#lib/sponsor.ts';

	let { sponsors, large = false }: { sponsors: SponsorView[]; large?: boolean } = $props();
</script>

<!-- Logos sit on white tiles, since most are drawn for a white page and vanish on a dark one. -->
<footer class="sponsors" class:large>
	<p class="label">Sponsored by</p>
	<ul>
		{#each sponsors as s (s.logo + s.name)}
			<li class:big={s.large}>
				{#if s.url && !large}
					<a href={s.url} rel="noopener nofollow" target="_blank">
						<img src={s.logo} alt={s.name} title={s.name} />
					</a>
				{:else}
					<img src={s.logo} alt={s.name} title={s.name} />
				{/if}
			</li>
		{/each}
	</ul>
</footer>

<style>
	.sponsors {
		margin-top: 2rem;
		text-align: center;
	}
	.label {
		margin: 0 0 0.6rem;
		font-size: 0.8rem;
		text-transform: uppercase;
		letter-spacing: 0.08em;
		color: var(--text-dim);
	}
	ul {
		list-style: none;
		margin: 0;
		padding: 0;
		display: flex;
		flex-wrap: wrap;
		justify-content: center;
		align-items: center;
		gap: 0.75rem 1.25rem;
	}
	li {
		background: #fff;
		border-radius: var(--radius);
		padding: 0.4rem 0.7rem;
	}
	img {
		display: block;
		height: 2.5rem;
		max-width: 9rem;
		object-fit: contain;
	}
	.big img {
		height: 4rem;
		max-width: 15rem;
	}
	.large {
		position: sticky;
		bottom: 0;
		background: var(--bg);
		padding: 1rem 0 0.25rem;
	}
	.large .label {
		font-size: 1rem;
	}
	.large img {
		height: 4rem;
		max-width: 14rem;
	}
	.large .big img {
		height: 6rem;
		max-width: 22rem;
	}
	@media print {
		li {
			padding: 0;
		}
	}
</style>
