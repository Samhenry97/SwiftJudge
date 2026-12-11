<script lang="ts">
	import { enhance } from '$app/forms';
	import DropZone from '#lib/components/DropZone.svelte';
	import { formatTime } from '#lib/format.ts';
	import { packageUrl } from '#lib/problem-urls.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	let busy = $state(false);
	const p = $derived(data.problem);
	const a = $derived(data.access);

	const LEVELS = [
		{
			value: 'contest',
			label: 'Contest only',
			about: 'Only staff of contests that use it can find it.'
		},
		{
			value: 'shared',
			label: 'Shared',
			about: 'Staff of any contest can find it in the library and add it. Never public.'
		},
		{ value: 'archive', label: 'Archive', about: 'Also public in the practice archive.' }
	] as const;
	const can = (to: string) =>
		to === p.visibility ||
		a.canPublish ||
		(p.visibility === 'contest' && to === 'shared' && a.canShare);
</script>

{#if form?.saved}<p class="notice" role="status">{form.saved}</p>{/if}
{#if form && 'warnings' in form && form.warnings?.length}
	<div class="notice">
		<ul>
			{#each form.warnings as w, i (i)}<li>{w}</li>{/each}
		</ul>
	</div>
{/if}

<section>
	<h2>Who can see it</h2>
	{#if form?.visibilityError}<p class="error" role="alert">{form.visibilityError}</p>{/if}
	<form method="POST" action="?/visibility" use:enhance>
		{#each LEVELS as l (l.value)}
			<label class="choice">
				<input
					type="radio"
					name="to"
					value={l.value}
					checked={p.visibility === l.value}
					disabled={!can(l.value)}
				/>
				<span><strong>{l.label}.</strong> {l.about}</span>
			</label>
		{/each}
		{#if !a.canPublish}
			<p class="dim small">
				Only site admins can publish to the archive or make a problem less visible.
			</p>
		{/if}
		<button class="btn">Save</button>
	</form>
	{#if p.visibility === 'archive'}
		<div class="row archive">
			<span>The archive shows version {p.archiveVersion}.</span>
			{#if a.canPublish && p.archiveVersion !== p.currentVersion}
				<form method="POST" action="?/archiveVersion" use:enhance>
					<button class="btn small">Show version {p.currentVersion} instead</button>
				</form>
			{/if}
		</div>
	{/if}
</section>

<section>
	<h2>Contests using it</h2>
	{#if form?.moveError}<p class="error" role="alert">{form.moveError}</p>{/if}
	{#if data.pins.length}
		<div class="table-wrap">
			<table class="table">
				<thead><tr><th>Contest</th><th>Letter</th><th>Version</th><th></th></tr></thead>
				<tbody>
					{#each data.pins as c (c.slug)}
						<tr>
							<td><a href="/c/{c.slug}/admin/problems">{c.name}</a></td>
							<td>{c.letter}</td>
							<td class="num">{c.version}</td>
							<td>
								{#if c.canMove && c.version !== p.currentVersion}
									<form method="POST" action="?/move" use:enhance>
										<input type="hidden" name="contest" value={c.slug} />
										<input type="hidden" name="version" value={p.currentVersion} />
										<button class="btn small">Move to version {p.currentVersion}</button>
									</form>
								{/if}
							</td>
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
	{:else}
		<p class="dim">No contest uses it yet.</p>
	{/if}
</section>

<section>
	<h2>Versions</h2>
	<div class="table-wrap">
		<table class="table">
			<thead>
				<tr>
					<th>Version</th><th>Title</th><th>Started</th><th>Last change</th><th>Judged</th><th></th>
				</tr>
			</thead>
			<tbody>
				{#each data.versions as v (v.version)}
					<tr>
						<td class="num">{v.version}{v.version === p.currentVersion ? ' (current)' : ''}</td>
						<td>{v.title}</td>
						<td class="num">{formatTime(v.createdAt)}</td>
						<td class="num">{v.updatedAt ? formatTime(v.updatedAt) : ''}</td>
						<td>{v.frozenAt ? 'Yes' : 'No'}</td>
						<td><a href={packageUrl(p.slug, v.version)}>Download package</a></td>
					</tr>
				{/each}
			</tbody>
		</table>
	</div>
</section>

<section class="card">
	<h2>Import a package into this problem</h2>
	<p class="dim">
		Replaces the statement, tests, files, checker and settings with the package's. Difficulty, tags
		and contests stay.
	</p>
	{#if form?.importError}<p class="error" role="alert">{form.importError}</p>{/if}
	<form
		method="POST"
		action="?/import"
		enctype="multipart/form-data"
		use:enhance={({ cancel }) => {
			if (!confirm("Replace this problem's content with the package?")) return cancel();
			busy = true;
			return async ({ update }) => {
				await update();
				busy = false;
			};
		}}
	>
		<div class="field">
			<DropZone
				name="package"
				label="Drop a package zip"
				hint="Kattis or ICPC, up to 40 MB."
				accept=".zip,application/zip"
				required
			/>
		</div>
		<button class="btn" disabled={busy}>{busy ? 'Importing...' : 'Import'}</button>
	</form>
</section>

<style>
	section {
		margin-bottom: 2rem;
	}
	.card h2 {
		margin-top: 0;
	}
	.choice {
		display: flex;
		gap: 0.6rem;
		align-items: baseline;
		margin-bottom: 0.6rem;
	}
	.small {
		font-size: 0.875rem;
	}
	.archive {
		margin-top: 1rem;
		align-items: center;
	}
</style>
