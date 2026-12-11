<script lang="ts">
	import ActivityLog from '#lib/components/ActivityLog.svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
</script>

<svelte:head><title>Activity · {data.contest.name} · SwiftJudge</title></svelte:head>

<h1>Activity</h1>
<ActivityLog entries={data.entries} more={data.more} actions={data.actions} filter={data.filter} />
