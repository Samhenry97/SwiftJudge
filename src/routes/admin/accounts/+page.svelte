<script lang="ts">
	import { enhance } from '$app/forms';
	import Pager from '#lib/components/Pager.svelte';
	import { formatTime } from '#lib/format.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
</script>

<svelte:head><title>Accounts · Admin · SwiftJudge</title></svelte:head>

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
<Pager info={data.pager} label="Account pages" />
