<script lang="ts">
	import { enhance } from '$app/forms';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	let busy = $state(false);
	const keep =
		() =>
		async ({ update }: { update: (o?: { reset?: boolean }) => Promise<void> }) =>
			update({ reset: false });
</script>

<svelte:head><title>Problems · {data.contest.name}</title></svelte:head>

{#if form?.error}<p class="error" role="alert">{form.error}</p>{/if}
{#if form?.saved}<p class="notice" role="status">{form.saved}</p>{/if}

{#if data.problems.length}
	<div class="list">
		{#each data.problems as p (p.problemId)}
			<div class="card item">
				<form class="row main" method="POST" action="?/update" use:enhance={keep}>
					<input type="hidden" name="problemId" value={p.problemId} />
					<label class="field letter">
						<span>Letter</span>
						<input name="letter" value={p.letter} maxlength="3" required />
					</label>
					<label class="field color">
						<span>Balloon</span>
						<input type="color" name="color" value={p.color ?? '#ffffff'} />
					</label>
					<div class="title">
						<a href="/problems/{p.slug}"><strong>{p.title}</strong></a>
						<span class="dim">
							Version {p.version}{#if p.version !== p.currentVersion}, newest is {p.currentVersion}{/if}
						</span>
					</div>
					{#if data.divisions.length}
						<fieldset class="divs">
							<legend>Divisions</legend>
							{#each data.divisions as d (d.id)}
								<label>
									<input
										type="checkbox"
										name="div.{d.id}"
										checked={!p.divisions || p.divisions.includes(d.id)}
									/>
									{d.name}
								</label>
							{/each}
						</fieldset>
					{/if}
					<button class="btn small">Save</button>
				</form>
				<div class="row side">
					{#if p.version !== p.currentVersion}
						<form method="POST" action="?/move" use:enhance={keep}>
							<input type="hidden" name="problemId" value={p.problemId} />
							<button class="btn small">Move to version {p.currentVersion}</button>
						</form>
					{/if}
					<form
						method="POST"
						action="?/remove"
						use:enhance={({ cancel }) => {
							if (!confirm(`Remove ${p.letter} from this contest? The problem itself stays.`))
								cancel();
							return keep();
						}}
					>
						<input type="hidden" name="problemId" value={p.problemId} />
						<button class="btn small danger">Remove</button>
					</form>
				</div>
			</div>
		{/each}
	</div>
{:else}
	<p class="dim">No problems yet.</p>
{/if}

<div class="cols">
	<section class="card">
		<h2>Add from the library</h2>
		{#if data.library.length}
			<form method="POST" action="?/add" use:enhance={keep}>
				<label class="field">
					<span>Problem</span>
					<select name="problemId" required>
						{#each data.library as l (l.id)}
							<option value={l.id}>{l.title} ({l.slug})</option>
						{/each}
					</select>
				</label>
				<button class="btn primary">Add</button>
			</form>
		{:else}
			<p class="dim">No other problems you can add.</p>
		{/if}
	</section>
	<section class="card">
		<h2>New problem</h2>
		<form method="POST" action="?/create" use:enhance>
			<label class="field">
				<span>Title</span>
				<input name="title" required maxlength="200" />
			</label>
			<button class="btn primary">Create</button>
		</form>
	</section>
	<section class="card">
		<h2>Import a package</h2>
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
				<span>Kattis or ICPC zip, up to 40 MB</span>
				<input type="file" name="package" accept=".zip,application/zip" required />
			</label>
			<button class="btn primary" disabled={busy}>{busy ? 'Importing...' : 'Import'}</button>
		</form>
	</section>
</div>
<p class="dim">
	New and imported problems start as contest only, so only this contest's staff see them.
</p>

<style>
	.list {
		display: grid;
		gap: 0.75rem;
		margin-bottom: 2rem;
	}
	.item {
		display: flex;
		flex-wrap: wrap;
		justify-content: space-between;
		gap: 0.5rem 1rem;
		align-items: end;
	}
	.main {
		flex-wrap: wrap;
		gap: 0.75rem;
		align-items: end;
	}
	.main .field {
		margin-bottom: 0;
	}
	.letter input {
		width: 4rem;
		font-weight: 700;
	}
	.color input {
		width: 3.5rem;
		height: 2.4rem;
		padding: 0.15rem;
	}
	.title {
		display: grid;
		min-width: 12rem;
	}
	.divs {
		border: 0;
		padding: 0;
		margin: 0;
		display: flex;
		gap: 0.75rem;
	}
	.divs legend {
		font-size: 0.875rem;
		font-weight: 600;
	}
	.side {
		gap: 0.5rem;
	}
	.cols {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(16rem, 1fr));
		gap: 1rem;
	}
	.cols h2 {
		margin-top: 0;
	}
</style>
