<script lang="ts">
	import AdminTabs from '#lib/components/AdminTabs.svelte';
	import type { LayoutProps } from './$types';

	let { children }: LayoutProps = $props();
</script>

<div class="wrap">
	<AdminTabs />
	{@render children()}
</div>
