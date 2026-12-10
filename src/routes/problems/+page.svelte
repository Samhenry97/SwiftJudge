<script lang="ts">
	import { enhance } from '$app/forms';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	let busy = $state(false);

	const VISIBILITY = { contest: 'Contest only', shared: 'Shared', archive: 'Archive' };
	const KIND = { standard: 'Standard', interactive: 'Interactive', testbox: 'Test box' };
</script>

<svelte:head><title>Problems · SwiftJudge</title></svelte:head>

<div class="wrap">
	<h1>Problems</h1>

	{#if data.canCreate}
		<div class="cols">
			<section class="card">
				<h2>New problem</h2>
				{#if form?.createError}<p class="error" role="alert">{form.createError}</p>{/if}
				<form method="POST" action="?/create" use:enhance>
					<label class="field">
						<span>Title</span>
						<input name="title" required maxlength="200" value={form?.title ?? ''} />
					</label>
					<label class="field">
						<span>Address</span>
						<input
							name="slug"
							maxlength="48"
							placeholder="Made from the title"
							value={form?.slug ?? ''}
						/>
					</label>
					<button class="btn primary">Create problem</button>
				</form>
			</section>
			<section class="card">
				<h2>Import a package</h2>
				<p class="dim">A Kattis or ICPC problem package as a zip, up to 40 MB.</p>
				{#if form?.importError}<p class="error" role="alert">{form.importError}</p>{/if}
				<form
					method="POST"
					action="?/import"
					enctype="multipart/form-data"
					use:enhance={() => {
						busy = true;
						return async ({ update }) => {
							await update();
							busy = false;
						};
					}}
				>
					<label class="field">
						<span>Package</span>
						<input type="file" name="package" accept=".zip,application/zip" required />
					</label>
					<button class="btn primary" disabled={busy}>{busy ? 'Importing...' : 'Import'}</button>
				</form>
			</section>
		</div>
	{:else}
		<p class="dim">
			Problems from contests you run, and problems other contests have shared. Create new ones from
			your contest's Problems page.
		</p>
	{/if}

	<form method="GET" class="row search">
		<input name="q" value={data.q} placeholder="Search titles" aria-label="Search titles" />
		<button class="btn">Search</button>
	</form>

	{#if data.problems.length}
		<div class="table-wrap">
			<table class="table">
				<thead>
					<tr><th>Title</th><th>Address</th><th>Kind</th><th>Visibility</th><th>Version</th></tr>
				</thead>
				<tbody>
					{#each data.problems as p (p.id)}
						<tr>
							<td><a href="/problems/{p.slug}">{p.title}</a></td>
							<td class="mono">{p.slug}</td>
							<td>{KIND[p.kind]}</td>
							<td>{VISIBILITY[p.visibility]}</td>
							<td class="num">{p.currentVersion}</td>
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
	{:else}
		<p class="dim">{data.q ? 'No problems match.' : 'No problems yet.'}</p>
	{/if}
</div>

<style>
	.cols {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(18rem, 1fr));
		gap: 1rem;
		margin-bottom: 1.5rem;
	}
	.cols h2 {
		margin-top: 0;
	}
	.search {
		margin-bottom: 1rem;
		max-width: 30rem;
	}
	.search input {
		flex: 1;
	}
</style>
