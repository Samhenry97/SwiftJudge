<script lang="ts">
	import { enhance } from '$app/forms';
	import { page } from '$app/state';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	const audience = (token: string) => `${page.url.origin}/a/${token}`;
	const keep =
		() =>
		async ({ update }: { update: (o?: { reset?: boolean }) => Promise<void> }) =>
			update({ reset: false });
</script>

<svelte:head><title>Teams · {data.contest.name}</title></svelte:head>

{#if form?.error}<p class="error" role="alert">{form.error}</p>{/if}
{#if form?.done}<p class="notice" role="status">{form.done}</p>{/if}

<h2>Audience links</h2>
<p class="dim">
	Anyone with a link can watch the public board without signing in. It stays frozen during the
	freeze{data.maskNames ? ' and shows aliases' : ''}.
</p>
<ul class="links">
	<li>
		<span>Whole contest</span>
		<a class="mono" href="/a/{data.audienceToken}">{audience(data.audienceToken)}</a>
	</li>
	{#each data.divisions as d (d.id)}
		<li>
			<span>{d.name}</span>
			<a class="mono" href="/a/{d.audienceToken}">{audience(d.audienceToken)}</a>
		</li>
	{/each}
</ul>

<h2>Divisions</h2>
<p class="dim">
	Each division gets its own board and audience link. Pick which problems a division gets on the
	Problems tab.
</p>
{#if data.divisions.length}
	<div class="table-wrap">
		<table class="table">
			<thead>
				<tr><th>Name</th><th>Alias prefix</th><th></th></tr>
			</thead>
			<tbody>
				{#each data.divisions as d (d.id)}
					<tr>
						<td>
							<input form="div-{d.id}" name="name" value={d.name} aria-label="Division name" />
						</td>
						<td>
							<input
								form="div-{d.id}"
								name="prefix"
								value={d.aliasPrefix ?? ''}
								placeholder="T"
								size="4"
								aria-label="Alias prefix"
							/>
						</td>
						<td class="row">
							<form id="div-{d.id}" method="POST" action="?/saveDivision" use:enhance={keep}>
								<input type="hidden" name="id" value={d.id} />
								<button class="btn small">Save</button>
							</form>
							<form method="POST" action="?/deleteDivision" use:enhance={keep}>
								<input type="hidden" name="id" value={d.id} />
								<button class="btn small danger">Delete</button>
							</form>
						</td>
					</tr>
				{/each}
			</tbody>
		</table>
	</div>
{/if}
<form method="POST" action="?/addDivision" class="row add" use:enhance>
	<label class="field">
		<span>New division</span>
		<input name="name" placeholder="High school" />
	</label>
	<label class="field">
		<span>Alias prefix</span>
		<input name="prefix" placeholder="H" size="4" />
	</label>
	<button class="btn">Add division</button>
</form>

<h2>Teams</h2>
{#if !data.teams.length}
	<p class="dim">No teams yet. Create team logins on the Logins tab.</p>
{:else}
	<p class="dim">
		Extensions give one team extra minutes at the end, for example for accessibility. Unofficial
		teams rank among themselves below everyone else. Staff who join start unofficial.
		{#if data.maskNames}Aliases are given out at random. Clear one to get a new one.{/if}
	</p>
	<div class="table-wrap">
		<table class="table">
			<thead>
				<tr>
					<th>Name</th>
					<th>Affiliation</th>
					{#if data.divisions.length}<th>Division</th>{/if}
					<th>Alias</th>
					<th>Seat</th>
					<th>Extra minutes</th>
					<th>Unofficial</th>
					<th></th>
				</tr>
			</thead>
			<tbody>
				{#each data.teams as t (t.id)}
					{@const f = `team-${t.id}`}
					<tr>
						<td>
							<input form={f} name="name" value={t.name} aria-label="Team name" />
							{#if t.username}<small class="dim mono">{t.username}</small>{/if}
						</td>
						<td>
							<input
								form={f}
								name="affiliation"
								value={t.affiliation ?? ''}
								aria-label="Affiliation"
							/>
						</td>
						{#if data.divisions.length}
							<td>
								<select form={f} name="division" value={t.divisionId ?? ''} aria-label="Division">
									<option value="">None</option>
									{#each data.divisions as d (d.id)}<option value={d.id}>{d.name}</option>{/each}
								</select>
							</td>
						{/if}
						<td>
							<input form={f} name="alias" value={t.alias ?? ''} size="6" aria-label="Alias" />
						</td>
						<td><input form={f} name="seat" value={t.seat ?? ''} size="6" aria-label="Seat" /></td>
						<td>
							<input
								form={f}
								name="extension"
								inputmode="numeric"
								value={t.extensionMs ? String(t.extensionMs / 60_000) : ''}
								placeholder="0"
								size="4"
								aria-label="Extra minutes"
							/>
						</td>
						<td class="center">
							<input
								form={f}
								type="checkbox"
								name="unofficial"
								checked={t.unofficial}
								aria-label="Unofficial"
							/>
						</td>
						<td>
							<form id={f} method="POST" action="?/saveTeam" use:enhance={keep}>
								<input type="hidden" name="id" value={t.id} />
								{#if !data.divisions.length}<input type="hidden" name="division" value="" />{/if}
								<button class="btn small">Save</button>
							</form>
						</td>
					</tr>
				{/each}
			</tbody>
		</table>
	</div>
{/if}

<style>
	h2 {
		margin-top: 2rem;
	}
	.center {
		text-align: center;
	}
	h2:first-of-type {
		margin-top: 0;
	}
	.links {
		list-style: none;
		padding: 0;
		display: grid;
		gap: 0.4rem;
	}
	.links li {
		display: flex;
		gap: 1rem;
		flex-wrap: wrap;
	}
	.links span {
		min-width: 9rem;
		font-weight: 600;
	}
	.links a {
		word-break: break-all;
	}
	.add {
		align-items: end;
		margin-top: 1rem;
	}
	.add .field {
		margin-bottom: 0;
	}
	td small {
		display: block;
	}
</style>
