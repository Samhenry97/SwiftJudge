<script lang="ts">
	import { enhance } from '$app/forms';
	import { ROLE_NAMES } from '#lib/format.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
</script>

<svelte:head><title>Staff · {data.contest.name} · SwiftJudge</title></svelte:head>

<h1>Staff</h1>
<p class="dim">
	Staff here sign in with their own SwiftJudge accounts. For staff without one, create a judge or
	runner login on the <a href="/c/{data.contest.slug}/admin/logins">Logins</a> page.
</p>

<section class="card add">
	<h2>Add staff</h2>
	{#if form?.message}<p class="error" role="alert">{form.message}</p>{/if}
	{#if form?.added}
		<p class="notice" role="status">
			{#if form.pending}
				Added {form.added}. They get the role when they sign in with that email.
			{:else}
				Added {form.added}.
			{/if}
		</p>
	{/if}
	<form method="POST" action="?/add" use:enhance class="row">
		<label class="field grow">
			<span>Email or username</span>
			<input name="who" required value={form && 'who' in form ? form.who : ''} />
		</label>
		<label class="field">
			<span>Role</span>
			<select name="role">
				{#each data.roles as r (r)}
					<option value={r} selected={r === 'judge'}>{ROLE_NAMES[r]}</option>
				{/each}
			</select>
		</label>
		<button class="btn primary">Add</button>
	</form>
</section>

{#if data.staff.length}
	<div class="table-wrap">
		<table class="table">
			<thead><tr><th>Who</th><th>Role</th><th></th></tr></thead>
			<tbody>
				{#each data.staff as s (s.id)}
					<tr>
						<td>
							{#if s.username}
								{s.displayName} <span class="dim">({s.username})</span>
							{:else}
								{s.invitedEmail} <span class="dim">(hasn't signed in yet)</span>
							{/if}
						</td>
						<td>{ROLE_NAMES[s.role]}</td>
						<td>
							{#if data.roles.includes(s.role)}
								<form method="POST" action="?/remove" use:enhance>
									<input type="hidden" name="id" value={s.id} />
									<button class="btn small">Remove</button>
								</form>
							{/if}
						</td>
					</tr>
				{/each}
			</tbody>
		</table>
	</div>
{:else}
	<p class="dim">No staff with site accounts yet.</p>
{/if}

<style>
	.add {
		margin-bottom: 2rem;
	}
	.add h2 {
		margin-top: 0;
	}
	.add form {
		align-items: end;
	}
	.add .field {
		margin-bottom: 0;
	}
	.grow {
		flex: 1;
		min-width: 14rem;
	}
</style>
