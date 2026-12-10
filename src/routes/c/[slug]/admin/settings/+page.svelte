<script lang="ts">
	import { enhance } from '$app/forms';
	import SettingsFields from '#lib/components/SettingsFields.svelte';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
</script>

<svelte:head><title>Settings · {data.contest.name}</title></svelte:head>

{#if form?.errors}
	<div class="error" role="alert">
		{#each form.errors as e, i (i)}<p>{e}</p>{/each}
	</div>
{/if}
{#if form?.saved}<p class="notice" role="status">{form.saved}</p>{/if}

<p class="dim">A problem's own settings win over these.</p>

<form
	method="POST"
	use:enhance={() =>
		async ({ update }) =>
			update({ reset: false })}
>
	<SettingsFields
		level="contest"
		own={data.own}
		inherited={data.inherited}
		inheritedFrom="site default"
		languages={data.languages}
	/>
	<button class="btn primary">Save settings</button>
</form>
