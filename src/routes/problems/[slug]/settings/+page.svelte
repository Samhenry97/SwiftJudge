<script lang="ts">
	import { enhance } from '$app/forms';
	import SettingsFields from '#lib/components/SettingsFields.svelte';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
</script>

{#if form?.errors}
	<div class="error" role="alert">
		{#each form.errors as e, i (i)}<p>{e}</p>{/each}
	</div>
{/if}
{#if form?.saved}<p class="notice" role="status">{form.saved}</p>{/if}

<p class="dim">
	Where this problem leaves a field empty, each contest's own setting applies, and then the site
	default.
</p>

<form
	method="POST"
	use:enhance={() =>
		async ({ update }) =>
			update({ reset: false })}
>
	<SettingsFields
		level="problem"
		own={data.own}
		inherited={data.inherited}
		inheritedFrom="site default"
		testbox={data.kind === 'testbox'}
	/>
	<button class="btn primary">Save settings</button>
</form>
