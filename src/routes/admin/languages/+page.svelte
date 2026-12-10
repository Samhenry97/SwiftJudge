<script lang="ts">
	import { enhance } from '$app/forms';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	const blank = {
		id: '',
		name: '',
		version: '',
		sourceName: '',
		extensions: '',
		compileCmd: '',
		runCmd: '',
		timeFactor: 1,
		memoryFactor: 1,
		maxProcesses: 1,
		editorMode: '',
		notes: '',
		enabled: true,
		ord: 0
	};
	const keep =
		() =>
		async ({ update }: { update: (o?: { reset?: boolean }) => Promise<void> }) =>
			update({ reset: false });
</script>

<svelte:head><title>Languages · Admin · SwiftJudge</title></svelte:head>

<div class="wrap">
	<p class="crumb"><a href="/admin">Admin</a></p>
	<h1>Languages</h1>
	<p class="dim">
		Commands run inside the sandbox, in the folder holding the source file. Write
		<span class="mono">{'{memory_mb}'}</span> for the memory limit in MB, before the memory factor.
		Teams see the name, version, commands and notes on the <a href="/languages">languages page</a>.
	</p>

	{#snippet editor(l: typeof blank, isNew: boolean)}
		<details class="card" open={isNew ? false : form?.id === l.id}>
			<summary>
				{#if isNew}<strong>Add a language</strong>{:else}
					<strong>{l.name}</strong>
					<span class="dim">{l.version || 'version not set'}</span>
					{#if !l.enabled}<span class="tag">Off</span>{/if}
				{/if}
			</summary>
			{#if form?.error && form.id === l.id}<p class="error" role="alert">{form.error}</p>{/if}
			{#if form?.saved && form.id === l.id && !isNew}<p class="notice" role="status">Saved.</p>{/if}
			<form method="POST" action="?/save" use:enhance={keep}>
				<input type="hidden" name="new" value={isNew ? 'yes' : 'no'} />
				<div class="grid">
					<label class="field">
						<span>ID</span>
						<input name="id" value={l.id} readonly={!isNew} required maxlength="32" />
					</label>
					<label class="field">
						<span>Name</span><input name="name" value={l.name} required />
					</label>
					<label class="field wide">
						<span>Version</span><input name="version" value={l.version} placeholder="gcc 14.2.0" />
					</label>
					<label class="field">
						<span>Source file name</span><input
							name="sourceName"
							value={l.sourceName}
							required
							placeholder="main.cpp"
						/>
					</label>
					<label class="field">
						<span>File extensions</span><input
							name="extensions"
							value={l.extensions}
							required
							placeholder="cpp cc"
						/>
					</label>
					<label class="field wide">
						<span>Compile command</span><input
							class="mono"
							name="compileCmd"
							value={l.compileCmd}
							placeholder="Leave empty if there's no compile step"
						/>
					</label>
					<label class="field wide">
						<span>Run command</span><input class="mono" name="runCmd" value={l.runCmd} required />
					</label>
					<label class="field">
						<span>Time factor</span><input
							name="timeFactor"
							value={l.timeFactor}
							inputmode="decimal"
						/>
					</label>
					<label class="field">
						<span>Memory factor</span><input
							name="memoryFactor"
							value={l.memoryFactor}
							inputmode="decimal"
						/>
					</label>
					<label class="field">
						<span>Process limit</span><input
							name="maxProcesses"
							value={l.maxProcesses}
							inputmode="numeric"
						/>
					</label>
					<label class="field">
						<span>Editor mode</span><input
							name="editorMode"
							value={l.editorMode}
							placeholder="cpp"
						/>
					</label>
					<label class="field">
						<span>Order</span><input name="ord" value={l.ord} inputmode="numeric" />
					</label>
					<label class="field wide">
						<span>Notes for teams</span><input name="notes" value={l.notes} maxlength="500" />
					</label>
				</div>
				<label class="check">
					<input type="checkbox" name="enabled" checked={l.enabled} /> On for all contests
				</label>
				<button class="btn primary">{isNew ? 'Add language' : 'Save'}</button>
			</form>
		</details>
	{/snippet}

	<div class="list">
		{#each data.languages as l (l.id)}{@render editor(l, false)}{/each}
		{@render editor(blank, true)}
	</div>
</div>

<style>
	.crumb {
		margin-bottom: 0.25rem;
		font-weight: 600;
	}
	.list {
		display: grid;
		gap: 0.75rem;
	}
	summary {
		cursor: pointer;
		display: flex;
		gap: 0.75rem;
		align-items: baseline;
	}
	form {
		margin-top: 1rem;
	}
	.grid {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(12rem, 1fr));
		gap: 0 1rem;
	}
	.wide {
		grid-column: 1 / -1;
	}
	.check {
		display: flex;
		gap: 0.4rem;
		align-items: center;
		margin-bottom: 1rem;
	}
</style>
