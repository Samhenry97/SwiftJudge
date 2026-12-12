<script lang="ts">
	import { enhance } from '$app/forms';
	import { ROLE_NAMES } from '#lib/format.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	const req = $derived(form && 'request' in form ? form.request : null);
	const preview = $derived(form && 'preview' in form ? form.preview : null);
	const created = $derived(form && 'created' in form ? form.created : null);
	const sheet = $derived(form && 'sheet' in form ? form.sheet : null);
	const createdRole = $derived(form && 'createdRole' in form ? form.createdRole : null);

	let role = $state('');
	let mode = $state<'one' | 'pattern' | 'csv'>('one');
	$effect.pre(() => {
		role = req?.role ?? data.roles.at(-1) ?? '';
		mode = req?.mode ?? 'one';
	});

	const problems = $derived(preview?.filter((p) => p.problem).length ?? 0);
	const placeholderHelp = 'team{n}';
</script>

<svelte:head><title>Logins · {data.contest.name} · SwiftJudge</title></svelte:head>

<h1>Logins</h1>
<p class="dim">
	Each login is a username and password for this contest only. People sign in at
	<span class="mono">swiftjudge.com/c/{data.contest.slug}/login</span>.
</p>

{#if created}
	<section class="card credentials" aria-live="polite">
		<div class="row head">
			<h2>
				{form?.wasReset
					? 'New password'
					: `${created.length} new ${created.length === 1 ? 'login' : 'logins'}`}
			</h2>
			<button class="btn small" type="button" onclick={() => print()}>Print login cards</button>
		</div>
		<p class="notice">
			Write these down or print them now. Passwords are stored scrambled, so this is the only time
			you'll see them. You can reset a password later if one gets lost.
		</p>
		<div class="table-wrap">
			<table class="table">
				<thead><tr><th>Username</th><th>Password</th></tr></thead>
				<tbody>
					{#each created as c (c.username)}
						<tr><td class="mono">{c.username}</td><td class="mono">{c.password}</td></tr>
					{/each}
				</tbody>
			</table>
		</div>
	</section>
{/if}

{#if sheet && createdRole}
	<!-- Only on paper: one card per login, cut along the dashed lines. -->
	<div class="sheet">
		<p class="sheet-head">
			{sheet.contestName}: {createdRole === 'team'
				? 'team logins'
				: `staff logins (${ROLE_NAMES[createdRole].toLowerCase()})`}
		</p>
		<div class="cards">
			{#each sheet.cards as c (c.username)}
				<div class="login-card">
					<p class="c-contest">{sheet.contestName}</p>
					{#if c.team}
						<p class="c-team">{c.team.alias ? `${c.team.alias} · ${c.team.name}` : c.team.name}</p>
						{#if c.team.affiliation}<p class="c-aff">{c.team.affiliation}</p>{/if}
					{:else}
						<p class="c-team">{ROLE_NAMES[createdRole]}</p>
					{/if}
					<dl>
						<dt>Sign in at</dt>
						<dd class="mono">{sheet.signIn}</dd>
						<dt>Username</dt>
						<dd class="mono big">{c.username}</dd>
						<dt>Password</dt>
						<dd class="mono big">{c.password}</dd>
					</dl>
				</div>
			{/each}
		</div>
	</div>
{/if}

{#if data.roles.length}
	<section class="card create">
		<h2>Create logins</h2>
		{#if form?.createError}<p class="error" role="alert">{form.createError}</p>{/if}
		<form
			method="POST"
			action="?/preview"
			use:enhance={() =>
				({ update }) =>
					update({ reset: false })}
		>
			<div class="cols">
				<label class="field">
					<span>Role</span>
					<select name="role" bind:value={role}>
						{#each data.roles as r (r)}
							<option value={r}>{ROLE_NAMES[r]}</option>
						{/each}
					</select>
				</label>
				<fieldset class="field modes">
					<span>Usernames</span>
					<label><input type="radio" name="mode" value="one" bind:group={mode} /> Type one</label>
					<label>
						<input type="radio" name="mode" value="pattern" bind:group={mode} /> Number a pattern
					</label>
					<label><input type="radio" name="mode" value="csv" bind:group={mode} /> From a CSV</label>
				</fieldset>
			</div>

			{#if mode === 'one'}
				<label class="field">
					<span>Username</span>
					<input
						name="username"
						maxlength="32"
						required
						value={req?.username ?? ''}
						autocapitalize="none"
					/>
				</label>
			{:else if mode === 'pattern'}
				<div class="cols">
					<label class="field">
						<span>Pattern</span>
						<input
							name="pattern"
							required
							placeholder={placeholderHelp}
							value={req?.pattern ?? ''}
						/>
						<small>{'{n}'} becomes 1, 2, 3 and so on.</small>
					</label>
					<label class="field">
						<span>How many</span>
						<input name="count" type="number" min="1" max="300" required value={req?.count ?? ''} />
					</label>
					<label class="field">
						<span>Start at</span>
						<input name="start" type="number" min="0" value={req?.start ?? 1} />
					</label>
				</div>
			{:else}
				<label class="field">
					<span>CSV</span>
					<textarea
						name="csv"
						required
						placeholder={'name,school\nByte Me,Central High\nOff By One,Westview'}
						>{req?.csv ?? ''}</textarea
					>
					<small>
						The first row names the columns.
						{#if role === 'team'}A <code>name</code> column sets team names and <code>school</code> sets
							affiliations.{/if}
					</small>
				</label>
				<div class="cols">
					<label class="field">
						<span>Pattern</span>
						<input name="pattern" placeholder={'{school}-{n}'} value={req?.pattern ?? ''} />
						<small>Use column names in braces, and {'{n}'} for the row number.</small>
					</label>
					<label class="field">
						<span>Or take usernames from a column</span>
						<input name="column" placeholder="username" value={req?.column ?? ''} />
					</label>
				</div>
			{/if}

			<div class="row">
				<button class="btn">Preview</button>
				<button class="btn primary" formaction="?/create">Create</button>
			</div>
		</form>

		{#if preview}
			<h3 class="preview-head">
				Preview: {preview.length}
				{preview.length === 1 ? 'login' : 'logins'}{#if problems}, <span class="bad">
						{problems} to fix
					</span>{/if}
			</h3>
			<div class="table-wrap">
				<table class="table">
					<thead>
						<tr>
							<th>Username</th>
							{#if preview.some((p) => p.team)}<th>Team</th><th>Affiliation</th>{/if}
							<th></th>
						</tr>
					</thead>
					<tbody>
						{#each preview as p, i (i)}
							<tr class:problem={p.problem}>
								<td class="mono">{p.username || '(empty)'}</td>
								{#if p.team}<td>{p.team.name}</td><td>{p.team.affiliation ?? ''}</td>{/if}
								<td class="bad">{p.problem ?? ''}</td>
							</tr>
						{/each}
					</tbody>
				</table>
			</div>
		{/if}
	</section>
{/if}

<h2>All logins</h2>
{#if form?.rowError}<p class="error" role="alert">{form.rowError}</p>{/if}
{#if data.logins.length}
	<div class="table-wrap">
		<table class="table">
			<thead>
				<tr><th>Username</th><th>Role</th><th>Team</th><th>State</th><th></th></tr>
			</thead>
			<tbody>
				{#each data.logins as l (l.id)}
					<tr class:off={l.disabledAt}>
						<td class="mono">{l.username}</td>
						<td>{ROLE_NAMES[l.role]}</td>
						<td>
							{l.teamName ?? ''}
							{#if l.affiliation}<span class="dim">· {l.affiliation}</span>{/if}
						</td>
						<td>{l.disabledAt ? 'Off' : 'On'}</td>
						<td>
							{#if data.roles.includes(l.role)}
								<div class="row actions">
									<form
										method="POST"
										action="?/reset"
										use:enhance={({ cancel }) => {
											if (
												!confirm(
													`Reset the password for ${l.username}? It's signed out everywhere.`
												)
											)
												cancel();
										}}
									>
										<input type="hidden" name="id" value={l.id} />
										<button class="btn small">Reset password</button>
									</form>
									{#if l.id !== data.self}
										<form method="POST" action="?/toggle" use:enhance>
											<input type="hidden" name="id" value={l.id} />
											<button class="btn small">{l.disabledAt ? 'Turn on' : 'Turn off'}</button>
										</form>
									{/if}
								</div>
							{/if}
						</td>
					</tr>
				{/each}
			</tbody>
		</table>
	</div>
{:else}
	<p class="dim">No logins yet.</p>
{/if}

<style>
	.create,
	.credentials {
		margin-bottom: 2rem;
	}
	.create h2,
	.credentials h2 {
		margin: 0;
	}
	.create h2 {
		margin-bottom: 1rem;
	}
	.head {
		justify-content: space-between;
		margin-bottom: 1rem;
	}
	.cols {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(13rem, 1fr));
		gap: 0 1rem;
	}
	.modes {
		border: 0;
		padding: 0;
		margin: 0 0 1rem;
	}
	.modes label {
		display: flex;
		gap: 0.4rem;
		align-items: center;
	}
	.preview-head {
		margin-top: 1.5rem;
	}
	.bad {
		color: var(--danger);
	}
	tr.off td {
		color: var(--text-dim);
	}
	.actions {
		gap: 0.5rem;
		flex-wrap: nowrap;
	}
	.sheet {
		display: none;
	}
	@media print {
		:global(.banner),
		h1,
		h1 + p,
		.create,
		.credentials,
		.sheet ~ * {
			display: none !important;
		}
		.sheet {
			display: block;
			color: #000;
		}
		.sheet-head {
			font-size: 9pt;
			margin: 0 0 4mm;
		}
		.cards {
			display: grid;
			grid-template-columns: 1fr 1fr;
		}
		.login-card {
			break-inside: avoid;
			padding: 6mm;
			border: 1px dashed #777;
			margin: -0.5px;
		}
		.login-card p {
			margin: 0;
		}
		.c-contest {
			font-size: 9pt;
		}
		.c-team {
			font-size: 13pt;
			font-weight: 700;
			margin-top: 1mm !important;
		}
		.c-aff {
			font-size: 9pt;
		}
		dl {
			margin: 3mm 0 0;
			display: grid;
			grid-template-columns: auto 1fr;
			gap: 1mm 4mm;
			align-items: baseline;
		}
		dt {
			font-size: 8pt;
		}
		dd {
			margin: 0;
			font-size: 9pt;
			overflow-wrap: anywhere;
		}
		dd.big {
			font-size: 13pt;
			font-weight: 700;
		}
	}
</style>
