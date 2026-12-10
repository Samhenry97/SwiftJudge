<script lang="ts">
	import { enhance } from '$app/forms';
	import { formatTime } from '#lib/format.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	const values = $derived(form && 'name' in form ? form : null);
</script>

<svelte:head><title>Admin · SwiftJudge</title></svelte:head>

<div class="wrap">
	<div class="head row">
		<h1>Admin</h1>
		<nav class="row links" aria-label="Admin pages">
			<a href="/problems">Problems</a>
			<a href="/admin/languages">Languages</a>
			<a href="/admin/tags">Tags</a>
			<a href="/admin/activity">Activity log</a>
		</nav>
	</div>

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

	<h2>Contests</h2>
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
	{:else}
		<p class="dim">No contests yet.</p>
	{/if}

	<h2>Accounts</h2>
	{#if form && 'accountError' in form}<p class="error" role="alert">{form.accountError}</p>{/if}
	<div class="table-wrap">
		<table class="table">
			<thead>
				<tr><th>Username</th><th>Name</th><th>Email</th><th>Joined</th><th>Site admin</th></tr>
			</thead>
			<tbody>
				{#each data.accounts as a (a.id)}
					<tr>
						<td>{a.username}</td>
						<td>{a.displayName}</td>
						<td>
							{a.email ?? ''}
							{#if a.email && !a.emailVerifiedAt}<span class="dim">(not confirmed)</span>{/if}
						</td>
						<td class="num">{formatTime(a.createdAt)}</td>
						<td>
							<form method="POST" action="?/setAdmin" use:enhance class="row">
								<input type="hidden" name="id" value={a.id} />
								<input type="hidden" name="admin" value={a.isAdmin ? 'false' : 'true'} />
								{#if a.isAdmin}<span class="tag">Admin</span>{/if}
								{#if a.id !== data.me}
									<button class="btn small">{a.isAdmin ? 'Remove' : 'Make admin'}</button>
								{/if}
							</form>
						</td>
					</tr>
				{/each}
			</tbody>
		</table>
	</div>
</div>

<style>
	.links {
		gap: 1rem;
	}
	.head {
		justify-content: space-between;
		align-items: baseline;
	}
	.create h2 {
		margin-top: 0;
	}
	.cols {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(14rem, 1fr));
		gap: 0 1rem;
	}
</style>
