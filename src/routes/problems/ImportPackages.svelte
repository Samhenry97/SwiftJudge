<script lang="ts">
	/**
	 * Imports one or more package zips. Each zip goes to the `import` action in its own request, one
	 * at a time, so a broken package only fails itself and each import stays small. Without
	 * JavaScript the form still posts the first zip the normal way.
	 */
	import { deserialize } from '$app/forms';
	import { invalidateAll } from '$app/navigation';
	import DropZone from '#lib/components/DropZone.svelte';

	const MAX_BYTES = 40 * 1024 * 1024;

	type Item = {
		file: File;
		state: 'waiting' | 'uploading' | 'processing' | 'done' | 'failed' | 'skipped';
		sent: number;
		slug?: string;
		warnings?: string[];
		error?: string;
	};

	let { serverError }: { serverError?: string } = $props();

	let items = $state<Item[]>([]);
	let running = $state(false);
	let stopping = $state(false);
	let input = $state<HTMLInputElement>();
	let chosen = $state<File[]>([]);

	const finished = $derived(
		items.filter((i) => i.state === 'done' || i.state === 'failed' || i.state === 'skipped').length
	);
	const current = $derived(items.find((i) => i.state === 'uploading' || i.state === 'processing'));
	// Uploading counts for 90% of a file and the server's work for the rest.
	const progress = $derived(
		items.length
			? (finished +
					(current?.state === 'uploading'
						? (current.sent / current.file.size) * 0.9
						: current
							? 0.9
							: 0)) /
					items.length
			: 0
	);
	const imported = $derived(items.filter((i) => i.state === 'done').length);
	const failed = $derived(items.filter((i) => i.state === 'failed').length);
	const warned = $derived(items.filter((i) => i.state === 'done' && i.warnings?.length).length);
	const skipped = $derived(items.filter((i) => i.state === 'skipped').length);

	function pick(picked: File[]) {
		if (running) return;
		const files = [...picked].sort((a, b) => a.name.localeCompare(b.name));
		items = files.map((file) => ({ file, state: 'waiting', sent: 0 }));
	}

	/** Posts one zip to the import action and reads the action result. */
	function send(item: Item): Promise<void> {
		return new Promise((resolve) => {
			const body = new FormData();
			body.append('package', item.file);
			const xhr = new XMLHttpRequest();
			xhr.open('POST', '?/import');
			xhr.setRequestHeader('accept', 'application/json');
			xhr.setRequestHeader('x-sveltekit-action', 'true');
			xhr.upload.onprogress = (e) => {
				item.sent = e.loaded;
				if (e.loaded >= e.total) item.state = 'processing';
			};
			xhr.upload.onload = () => (item.state = 'processing');
			xhr.onload = () => {
				try {
					const r = deserialize(xhr.responseText);
					if (r.type === 'redirect') {
						const url = new URL(r.location, location.href);
						item.slug = decodeURIComponent(url.pathname.split('/').pop() ?? '');
						const w = url.searchParams.get('imported');
						item.warnings = w ? w.split('\n') : [];
						item.state = 'done';
					} else if (r.type === 'failure') {
						item.error = String(r.data?.importError ?? 'The import failed.');
						item.state = 'failed';
					} else if (r.type === 'error') {
						item.error = r.error?.message ?? `The server returned ${xhr.status}.`;
						item.state = 'failed';
					} else {
						item.error = 'The server gave no result.';
						item.state = 'failed';
					}
				} catch {
					item.error = `The server returned ${xhr.status}.`;
					item.state = 'failed';
				}
				resolve();
			};
			xhr.onerror = () => {
				item.error = 'The upload stopped. Check your connection.';
				item.state = 'failed';
				resolve();
			};
			xhr.send(body);
		});
	}

	async function run(e: SubmitEvent) {
		e.preventDefault();
		if (running || !items.length) return;
		running = true;
		stopping = false;
		for (const item of items) {
			if (item.state !== 'waiting') continue;
			if (stopping) break;
			if (item.file.size > MAX_BYTES) {
				item.error = 'Over 40 MB.';
				item.state = 'failed';
				continue;
			}
			item.state = 'uploading';
			await send(item);
		}
		for (const item of items) if (item.state === 'waiting') item.state = 'skipped';
		running = false;
		stopping = false;
		await invalidateAll();
	}

	function reset() {
		items = [];
		chosen = [];
		if (input) input.value = '';
	}

	const LABEL = {
		waiting: 'Waiting',
		uploading: 'Uploading',
		processing: 'Importing',
		done: 'Imported',
		failed: 'Failed',
		skipped: 'Not imported'
	};
	const mb = (n: number) => `${(n / 1024 / 1024).toFixed(1)} MB`;
</script>

<p class="dim">
	Kattis or ICPC problem packages as zips, up to 40 MB each. Pick as many as you like.
</p>
{#if serverError}<p class="error" role="alert">{serverError}</p>{/if}
<form method="POST" action="?/import" enctype="multipart/form-data" onsubmit={run}>
	<DropZone
		bind:input
		bind:files={chosen}
		name="package"
		label="Drop package zips here"
		accept=".zip,application/zip"
		multiple
		required
		disabled={running}
		onchange={pick}
	/>
	<div class="row">
		{#if running}
			<button type="button" class="btn" disabled={stopping} onclick={() => (stopping = true)}>
				{stopping ? 'Stopping after this one' : 'Stop'}
			</button>
		{:else if items.length && finished === items.length}
			<button type="button" class="btn" onclick={reset}>Clear</button>
		{:else}
			<button class="btn primary" disabled={!items.length}>
				{items.length > 1 ? `Import ${items.length} packages` : 'Import'}
			</button>
		{/if}
	</div>
</form>

{#if items.length}
	<div class="status">
		<div
			class="bar"
			role="progressbar"
			aria-label="Import progress"
			aria-valuemin="0"
			aria-valuemax={items.length}
			aria-valuenow={finished}
		>
			<div class="fill" class:failed={failed > 0} style:width="{progress * 100}%"></div>
		</div>
		<p class="summary num" aria-live="polite">
			{#if running}
				{finished} of {items.length}{#if current}: <span class="mono">
						{current.file.name}
					</span>{/if}
			{:else if finished}
				{imported} imported{#if warned}, {warned} with warnings{/if}{#if failed}, {failed} failed{/if}{#if skipped},
					{skipped} not imported{/if}.
			{:else}
				{items.length}
				{items.length === 1 ? 'package' : 'packages'}, {mb(
					items.reduce((s, i) => s + i.file.size, 0)
				)}.
			{/if}
		</p>
		<ul class="files">
			{#each items as item (item)}
				<li class={item.state}>
					<span class="name mono">{item.file.name}</span>
					<span class="state">
						{#if item.state === 'uploading'}
							{LABEL.uploading} {Math.round((item.sent / item.file.size) * 100)}%
						{:else if item.state === 'done' && item.slug}
							<a href="/problems/{item.slug}">{LABEL.done}</a>
						{:else}
							{LABEL[item.state]}
						{/if}
					</span>
					{#if item.error}<span class="note error-text">{item.error}</span>{/if}
					{#if item.warnings?.length}
						<details class="note">
							<summary>
								{item.warnings.length}
								{item.warnings.length === 1 ? 'warning' : 'warnings'}
							</summary>
							<ul>
								{#each item.warnings as w, i (i)}<li>{w}</li>{/each}
							</ul>
						</details>
					{/if}
				</li>
			{/each}
		</ul>
	</div>
{/if}

<style>
	.row {
		margin-top: 0.75rem;
	}
	.status {
		margin-top: 1rem;
	}
	.bar {
		height: 0.9rem;
		border: var(--outline);
		border-radius: 999px;
		background: var(--surface-sunk);
		overflow: hidden;
	}
	.fill {
		height: 100%;
		background: var(--accent-fill);
		transition: width 200ms ease;
	}
	.fill.failed {
		background: linear-gradient(90deg, var(--accent-fill), var(--sun));
	}
	.summary {
		margin: 0.5rem 0;
		font-size: 0.9rem;
	}
	.files {
		list-style: none;
		margin: 0;
		padding: 0;
		max-height: 16rem;
		overflow-y: auto;
		border-top: 1px solid var(--line);
		font-size: 0.85rem;
	}
	.files > li {
		display: grid;
		grid-template-columns: 1fr auto;
		gap: 0.1rem 0.75rem;
		padding: 0.35rem 0.1rem;
		border-bottom: 1px solid var(--line);
	}
	.name {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.state {
		color: var(--text-dim);
		font-variant-numeric: tabular-nums;
	}
	.uploading .state,
	.processing .state {
		color: var(--sky);
	}
	.done .state {
		color: var(--accent);
	}
	.failed .state,
	.error-text {
		color: var(--danger);
	}
	.note {
		grid-column: 1 / -1;
	}
	.note ul {
		margin: 0.25rem 0;
		padding-left: 1.25rem;
	}
	summary {
		cursor: pointer;
		color: var(--sun);
	}
</style>
