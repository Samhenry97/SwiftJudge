<script lang="ts">
	/** A profile picture, or a blank head and shoulders when there isn't one. */
	let { src, size = 32 }: { src: string | null; size?: number } = $props();
	let broken = $state(false);
</script>

{#if src && !broken}
	<img
		class="avatar"
		{src}
		alt=""
		width={size}
		height={size}
		style:--size="{size}px"
		onerror={() => (broken = true)}
	/>
{:else}
	<svg class="avatar blank" viewBox="0 0 32 32" style:--size="{size}px" aria-hidden="true">
		<circle cx="16" cy="12.6" r="5.6" />
		<path d="M4.5 33C4.5 25.2 9.6 20.8 16 20.8S27.5 25.2 27.5 33Z" />
	</svg>
{/if}

<style>
	.avatar {
		display: block;
		flex: none;
		width: var(--size);
		height: var(--size);
		border-radius: 50%;
		object-fit: cover;
		background: var(--surface-2);
		box-shadow: 0 0 0 1px var(--line);
	}
	.blank {
		fill: var(--text-dim);
		overflow: hidden;
	}
</style>
