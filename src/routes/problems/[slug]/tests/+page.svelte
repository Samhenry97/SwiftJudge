<script lang="ts">
	import { enhance } from '$app/forms';
	import DropZone from '#lib/components/DropZone.svelte';
	import { testUrl } from '#lib/problem-urls.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	let busy = $state(false);
	const v = $derived(data.problem.currentVersion);

	const size = (b: number) =>
		b < 1024
			? `${b} B`
			: b < 1048576
				? `${(b / 1024).toFixed(1)} KB`
				: `${(b / 1048576).toFixed(1)} MB`;
	const keep =
		() =>
		async ({ update }: { update: (o?: { reset?: boolean }) => Promise<void> }) =>
			update({ reset: false });
	const upload = () => {
		busy = true;
		return async ({ update }: { update: () => Promise<void> }) => {
			await update();
			busy = false;
		};
	};
</script>

{#if form?.testError}<p class="error" role="alert">{form.testError}</p>{/if}
{#if form?.saved}<p class="notice" role="status">{form.saved}</p>{/if}

<p class="dim">
	Tests run in this order, and every test runs on every submission. Samples come first and show on
	the problem page.
	{#if data.kind === 'interactive'}
		The interactor gets each test's input and answer files as its first two arguments. To show a
		sample's exchange on the problem page, upload a zip with a <span class="mono">
			.interaction
		</span>
		file next to its <span class="mono">.in</span> and <span class="mono">.ans</span>.
	{/if}
</p>

{#if data.tests.length}
	<div class="table-wrap">
		<table class="table">
			<thead>
				<tr><th>#</th><th>Name</th><th>Sample</th><th>Input</th><th>Answer</th><th></th></tr>
			</thead>
			<tbody>
				{#each data.tests as t, i (t.ord)}
					<tr>
						<td class="num">{t.ord}</td>
						<td>
							<span class="mono">{t.name}</span>
							{#if t.hasInteraction}<br /><a
									class="dim"
									href={testUrl(data.problem.slug, v, t.ord, 'interaction')}
								>
									Interaction
								</a>{/if}
						</td>
						<td>
							<form method="POST" action="?/sample" use:enhance={keep}>
								<input type="hidden" name="ord" value={t.ord} />
								<input type="hidden" name="on" value={t.isSample ? 'no' : 'yes'} />
								<button class="link-btn">{t.isSample ? 'Sample' : 'Hidden'}</button>
							</form>
						</td>
						<td>
							{#if t.input !== null}<pre>{t.input}</pre>{/if}
							<a href={testUrl(data.problem.slug, v, t.ord, 'in')}>{size(t.inputSize)}</a>
						</td>
						<td>
							{#if t.answer !== null}<pre>{t.answer}</pre>{/if}
							<a href={testUrl(data.problem.slug, v, t.ord, 'ans')}>{size(t.answerSize)}</a>
						</td>
						<td class="actions">
							<form method="POST" action="?/move" use:enhance={keep}>
								<input type="hidden" name="ord" value={t.ord} />
								<button
									class="btn small"
									name="dir"
									value="up"
									disabled={i === 0}
									aria-label="Move test {t.ord} up"
								>
									↑
								</button>
								<button
									class="btn small"
									name="dir"
									value="down"
									disabled={i === data.tests.length - 1}
									aria-label="Move test {t.ord} down"
								>
									↓
								</button>
							</form>
							<form
								method="POST"
								action="?/remove"
								use:enhance={({ cancel }) => {
									if (!confirm(`Delete test ${t.ord}?`)) cancel();
									return keep();
								}}
							>
								<input type="hidden" name="ord" value={t.ord} />
								<button class="btn small danger">Delete</button>
							</form>
						</td>
					</tr>
				{/each}
			</tbody>
		</table>
	</div>
{:else}
	<p class="dim">No tests yet.</p>
{/if}

<div class="cols">
	<section class="card">
		<h2>Add a test</h2>
		<form method="POST" action="?/add" enctype="multipart/form-data" use:enhance={upload}>
			<label class="field">
				<span>Input</span>
				<textarea name="input" rows="5"></textarea>
			</label>
			<div class="or">
				<DropZone compact name="inputFile" label="Or drop an input file" />
			</div>
			<label class="field">
				<span>Answer</span>
				<textarea name="answer" rows="5"></textarea>
			</label>
			<div class="or">
				<DropZone compact name="answerFile" label="Or drop an answer file" />
			</div>
			<label class="field">
				<span>Name</span>
				<input name="name" maxlength="100" placeholder="Numbered for you" />
			</label>
			<label class="check"><input type="checkbox" name="isSample" /> Sample</label>
			<button class="btn primary" disabled={busy}>Add test</button>
		</form>
	</section>
	<section class="card">
		<h2>Upload a zip of tests</h2>
		<p class="dim">
			Pairs like <span class="mono">1.in</span> and <span class="mono">1.ans</span> (or
			<span class="mono">.out</span>). Files in a folder named sample become samples.
		</p>
		<form method="POST" action="?/zip" enctype="multipart/form-data" use:enhance={upload}>
			<div class="field">
				<DropZone name="zip" label="Drop a zip of tests" accept=".zip,application/zip" required />
			</div>
			<label class="check">
				<input type="checkbox" name="replace" /> Replace all current tests
			</label>
			<button class="btn primary" disabled={busy}>{busy ? 'Uploading...' : 'Upload'}</button>
		</form>
	</section>
</div>

<style>
	pre {
		margin: 0 0 0.25rem;
		max-height: 8rem;
		max-width: 20rem;
		overflow: auto;
		font-size: 0.8rem;
		background: var(--surface-sunk);
		padding: 0.3rem 0.5rem;
		border-radius: 4px;
	}
	.actions {
		display: flex;
		gap: 0.4rem;
	}
	.actions form {
		display: flex;
		gap: 0.25rem;
	}
	.cols {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(20rem, 1fr));
		gap: 1rem;
		margin-top: 1.5rem;
	}
	.cols h2 {
		margin-top: 0;
	}
	.or {
		margin: -0.5rem 0 1rem;
	}
	.check {
		display: flex;
		gap: 0.4rem;
		align-items: center;
		margin-bottom: 0.8rem;
	}
</style>
