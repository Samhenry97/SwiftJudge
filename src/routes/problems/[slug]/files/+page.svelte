<script lang="ts">
	import { enhance } from '$app/forms';
	import DropZone from '#lib/components/DropZone.svelte';
	import { fileUrl } from '#lib/problem-urls.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	let busy = $state(false);

	const LABEL = {
		checker: 'Checker',
		interactor: 'Interactor',
		testbox: 'Test box program'
	};
	const ABOUT = {
		checker:
			'Replaces the normal output comparison. Uses the Kattis output validator interface: it runs as "checker input answer feedback_dir" with the team\'s output on stdin, and exits 42 to accept or 43 to reject.',
		interactor:
			'For interactive problems. Uses the Kattis interface: it runs as "interactor input answer feedback_dir", reads the team\'s output on stdin and writes their input on stdout, then exits 42 to accept or 43 to reject. Anything it writes to feedback_dir/judgemessage.txt shows to judges.',
		testbox:
			"For test box problems. Teams send it input and see its output, under the problem's limits. They solve the problem with a normal submission, judged on the tests."
	};
	const size = (b: number) =>
		b < 1048576 ? `${(b / 1024).toFixed(1)} KB` : `${(b / 1048576).toFixed(1)} MB`;
	const upload = () => {
		busy = true;
		return async ({ update }: { update: () => Promise<void> }) => {
			await update();
			busy = false;
		};
	};
	const shown = $derived(
		data.programs.filter(
			(p) =>
				p.ref ||
				p.role === 'checker' ||
				(p.role === 'interactor' && data.kind === 'interactive') ||
				(p.role === 'testbox' && data.kind === 'testbox')
		)
	);
</script>

{#if form?.saved}<p class="notice" role="status">{form.saved}</p>{/if}

<h2>Images and attachments</h2>
{#if form?.fileError}<p class="error" role="alert">{form.fileError}</p>{/if}
{#if data.files.length}
	<div class="table-wrap">
		<table class="table">
			<thead><tr><th>Name</th><th>Kind</th><th>Size</th><th></th></tr></thead>
			<tbody>
				{#each data.files as f (f.name)}
					<tr>
						<td>
							<a
								class="mono"
								href={fileUrl(data.problem.slug, data.problem.currentVersion, f.name)}
							>
								{f.name}
							</a>
						</td>
						<td>{f.kind === 'image' ? 'Image' : 'Attachment'}</td>
						<td class="num">{size(f.size)}</td>
						<td>
							<form method="POST" action="?/removeFile" use:enhance>
								<input type="hidden" name="name" value={f.name} />
								<button class="btn small danger">Delete</button>
							</form>
						</td>
					</tr>
				{/each}
			</tbody>
		</table>
	</div>
{:else}
	<p class="dim">No files yet.</p>
{/if}
<form
	class="card upload"
	method="POST"
	action="?/upload"
	enctype="multipart/form-data"
	use:enhance={upload}
>
	<div class="row">
		<div class="field grow">
			<span>Files</span>
			<DropZone name="files" label="Drop files here" multiple required />
		</div>
		<label class="field">
			<span>Kind</span>
			<select name="kind">
				<option value="image">Image for the statement</option>
				<option value="attachment">Attachment teams can download</option>
			</select>
		</label>
	</div>
	<button class="btn primary" disabled={busy}>Upload</button>
	<small class="dim">A file with the same name replaces the old one.</small>
</form>

{#if form?.programError}<p class="error" role="alert">{form.programError}</p>{/if}
{#each shown as p (p.role)}
	<h2>{LABEL[p.role]}</h2>
	<p class="dim">{ABOUT[p.role]}</p>
	{#if p.ref}
		<p>
			<span class="mono">{p.ref.fileName}</span> in
			{data.languages.find((l) => l.id === p.ref!.languageId)?.name ?? p.ref.languageId}
			{#if p.ref.extra.length}, with {p.ref.extra.join(', ')}{/if}
		</p>
		<form method="POST" action="?/removeProgram" use:enhance>
			<input type="hidden" name="role" value={p.role} />
			<button class="btn small danger">Remove {LABEL[p.role].toLowerCase()}</button>
		</form>
	{/if}
	<form
		class="card upload"
		method="POST"
		action="?/program"
		enctype="multipart/form-data"
		use:enhance={upload}
	>
		<input type="hidden" name="role" value={p.role} />
		<div class="row">
			<div class="field grow">
				<span>Source file</span>
				<DropZone name="source" label="Drop the source file" required />
			</div>
			<label class="field">
				<span>Language</span>
				<select name="languageId" value={p.ref?.languageId ?? 'cpp'}>
					{#each data.languages as l (l.id)}<option value={l.id}>{l.name}</option>{/each}
				</select>
			</label>
			<div class="field grow">
				<span>Other files it needs</span>
				<DropZone name="extra" label="Drop any headers or data" multiple />
			</div>
		</div>
		<button class="btn" disabled={busy}>{p.ref ? 'Replace' : 'Upload'}</button>
	</form>
{/each}

<style>
	.upload {
		margin: 1rem 0 2rem;
	}
	.upload .row {
		flex-wrap: wrap;
		gap: 1rem;
		align-items: end;
	}
	.grow {
		flex: 1 1 16rem;
	}
	h2 {
		margin-top: 1.5rem;
	}
</style>
