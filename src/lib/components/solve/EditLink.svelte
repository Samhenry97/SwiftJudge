<script lang="ts">
	let { href }: { href: string } = $props();
</script>

<a class="edit" {href}>
	<svg viewBox="0 0 16 16" aria-hidden="true">
		<path d="M11 2.5l2.5 2.5L5.5 13H3v-2.5zM9.5 4l2.5 2.5" />
	</svg>
	Edit
</a>

<style>
	.edit {
		display: inline-flex;
		flex: none;
		align-items: center;
		gap: 0.3rem;
		margin-left: auto;
		font-size: 0.85rem;
		font-weight: 500;
		color: var(--text-dim);
		text-decoration: none;
	}
	.edit:hover,
	.edit:focus-visible {
		color: var(--text);
		text-decoration: underline;
	}
	svg {
		width: 0.95em;
		height: 0.95em;
		fill: none;
		stroke: currentColor;
		stroke-width: 1.6;
		stroke-linecap: round;
		stroke-linejoin: round;
	}
</style>
