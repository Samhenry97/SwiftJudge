<script lang="ts">
	import ActivityLog from '#lib/components/ActivityLog.svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
</script>

<svelte:head><title>Activity · Admin · SwiftJudge</title></svelte:head>

<div class="wrap">
	<p><a href="/admin">Admin</a></p>
	<h1>Activity log</h1>
	<ActivityLog
		entries={data.entries}
		more={data.more}
		actions={data.actions}
		filter={data.filter}
		showContest
	/>
</div>
