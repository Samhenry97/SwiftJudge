<script lang="ts">
	import { enhance } from '$app/forms';
	import TagName from './TagName.svelte';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
</script>

<svelte:head><title>Tags · Admin · SwiftJudge</title></svelte:head>

<p class="dim">One shared list, so the same topic doesn't end up under three spellings.</p>
{#if form?.error}<p class="error" role="alert">{form.error}</p>{/if}
{#if form?.saved}<p class="notice" role="status">{form.saved}</p>{/if}

<form class="row add" method="POST" action="?/add" use:enhance>
	<input
		name="name"
		maxlength="40"
		required
		placeholder="dynamic programming"
		aria-label="New tag"
		value={form && 'name' in form ? form.name : ''}
	/>
	<button class="btn primary">Add tag</button>
</form>

{#if data.tags.length}
	<div class="table-wrap">
		<table class="table">
			<thead><tr><th>Tag</th><th>Problems</th><th></th></tr></thead>
			<tbody>
				{#each data.tags as t (t.id)}
					<tr>
						<td>
							<TagName id={t.id} name={t.name} />
						</td>
						<td class="num">{t.problems}</td>
						<td>
							<form
								method="POST"
								action="?/remove"
								use:enhance={({ cancel }) => {
									if (!confirm(`Delete ${t.name}? It comes off ${t.problems} problems.`)) cancel();
								}}
							>
								<input type="hidden" name="id" value={t.id} />
								<button class="btn small danger">Delete</button>
							</form>
						</td>
					</tr>
				{/each}
			</tbody>
		</table>
	</div>
{:else}
	<p class="dim">No tags yet.</p>
{/if}

<style>
	.add {
		margin-bottom: 1.5rem;
		max-width: 32rem;
	}
	.add input {
		flex: 1;
	}
</style>
