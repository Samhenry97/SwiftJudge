<script lang="ts">
	/** The swift over a cursor. With `blink`, the cursor blinks, for big uses like the home page. */
	let { size = 28, blink = false }: { size?: number; blink?: boolean } = $props();
</script>

<svg width={size} height={size} viewBox="1.5 1.5 28 28" aria-hidden="true" fill="currentColor">
	<path
		d="M28.5 16C27.5 14.3 25 13.5 21.5 13.7C18 8.5 12 4.4 3.5 2.5C9 7.3 12.3 11.3 13.8 14.5L12 14.8L4.5 11.5L8.3 16L4.5 20.5L12 17.2L13.8 17.5C12.3 20.7 9 24.7 3.5 29.5C12 27.6 18 23.5 21.5 18.3C25 18.5 27.5 17.7 28.5 16Z"
		transform="translate(12 15.6) scale(0.76) translate(-16 -16)"
	/>
	<rect class:blink x="21.5" y="20" width="7" height="3.2" rx="1" />
</svg>

<style>
	.blink {
		animation: blink 1.1s steps(1) infinite;
	}
	@keyframes blink {
		50% {
			opacity: 0;
		}
	}
</style>
