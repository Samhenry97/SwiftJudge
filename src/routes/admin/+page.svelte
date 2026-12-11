<script lang="ts">
	import { enhance } from '$app/forms';
	import Pager from '#lib/components/Pager.svelte';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	const values = $derived(form && 'name' in form ? form : null);
</script>

<svelte:head><title>Contests · Admin · SwiftJudge</title></svelte:head>

<section class="card create">
	<h2>New contest</h2>
	{#if form?.contestError}<p class="error" role="alert">{form.contestError}</p>{/if}
	<form method="POST" action="?/createContest" use:enhance>
		<div class="cols">
			<label class="field">
				<span>Name</span>
				<input name="name" required maxlength="120" value={values?.name ?? ''} />
			</label>
			<label class="field">
				<span>Address</span>
				<input
					name="slug"
					maxlength="48"
					placeholder="Made from the name"
					value={values?.slug ?? ''}
				/>
				<small>swiftjudge.com/c/your-address</small>
			</label>
			<label class="field">
				<span>Kind</span>
				<select name="visibility" value={values?.visibility ?? 'private'}>
					<option value="private">Private: teams get logins from you</option>
					<option value="open">Open: listed, anyone with an account can join</option>
				</select>
			</label>
		</div>
		<button class="btn primary">Create contest</button>
	</form>
</section>

<h2 id="contests">Contests</h2>
{#if data.contests.length}
	<div class="table-wrap">
		<table class="table">
			<thead><tr><th>Name</th><th>Address</th><th>Kind</th><th>State</th></tr></thead>
			<tbody>
				{#each data.contests as c (c.id)}
					<tr>
						<td><a href="/c/{c.slug}/admin">{c.name}</a></td>
						<td class="mono">/c/{c.slug}</td>
						<td>{c.visibility === 'open' ? 'Open' : 'Private'}</td>
						<td>{c.state === 'closed' ? 'Closed' : 'Active'}</td>
					</tr>
				{/each}
			</tbody>
		</table>
	</div>
	<Pager info={data.pager} anchor="contests" label="Contest pages" />
{:else}
	<p class="dim">No contests yet.</p>
{/if}

<style>
	.create h2 {
		margin-top: 0;
	}
	.cols {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(14rem, 1fr));
		gap: 0 1rem;
	}
</style>
