<script lang="ts">
	import { enhance } from '$app/forms';
	import { invalidate } from '$app/navigation';
	import { untrack } from 'svelte';
	import CodeBox from '#lib/components/CodeBox.svelte';
	import TestResults from '#lib/components/TestResults.svelte';
	import VerdictTag from '#lib/components/VerdictTag.svelte';
	import { formatSize, formatTime } from '#lib/format.ts';
	import { EXPECTED_VERDICTS } from '#lib/solutions.ts';
	import { VERDICT_NAMES } from '#lib/verdicts.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	const base = $derived(`/problems/${data.problem.slug}/test`);
	let version = $state(untrack(() => data.problem.currentVersion));
	let language = $state(untrack(() => data.languages[0]?.id ?? ''));
	let source = $state('');
	let busy = $state(false);
	// After a failed run or save, put the code back in the box.
	$effect.pre(() => {
		const f = form;
		if (f && 'source' in f && typeof f.source === 'string') {
			untrack(() => {
				source = f.source as string;
				language = String(f.languageId ?? '');
			});
		}
	});

	// Put an opened solution in the code box. Polling reloads the page data while runs go, so this
	// only fills the box when a different solution opens.
	let shown = '';
	$effect.pre(() => {
		const o = data.opened;
		if (!o || o.id === shown) return;
		shown = o.id;
		if (o.source === null) return;
		const text = o.source;
		untrack(() => {
			source = text;
			language = o.languageId;
		});
	});
	/** Runs of an opened solution keep its name, marked once the code changes. */
	const label = $derived.by(() => {
		const o = data.opened;
		if (!o || o.source === null) return '';
		return source === o.source ? o.name : `${o.name}, edited`;
	});

	const active = $derived((data.runs ?? []).some((r) => r.state !== 'done'));
	// Poll while anything is waiting or running.
	$effect(() => {
		if (!active) return;
		const t = setInterval(() => invalidate('app:testruns'), 700);
		return () => clearInterval(t);
	});

	/** Each solution's latest run, for the solutions table. */
	const latest = $derived.by(() => {
		const m = new Map<string, NonNullable<typeof data.runs>[number]>();
		for (const r of data.runs ?? [])
			if (r.solutionId && !m.has(r.solutionId)) m.set(r.solutionId, r);
		return m;
	});

	const STATE = { queued: 'Waiting', judging: 'Running' };
	const stateLabel = (s: string) => STATE[s as keyof typeof STATE] ?? s;
	/** How far a running test run has got, from 0 to 1. */
	const done = (p: { steps: { to: number }[] } | null) => p?.steps.at(-1)?.to ?? 0;

	const submitting = () => {
		busy = true;
		return async ({ update }: { update: () => Promise<void> }) => {
			await update();
			busy = false;
		};
	};
</script>

{#if data.runs === null}
	<p class="notice">
		Can't reach the judging queue right now, so test runs are off. In dev, start the app with
		<code>pnpm dev</code>. You can still save and delete solutions here.
	</p>
{/if}
{#if form && 'saved' in form}<p class="notice" role="status">{form.saved}</p>{/if}

<div class="version row">
	<label class="field">
		<span>Test against</span>
		<select bind:value={version}>
			{#each data.versions as v (v.version)}
				<option value={v.version}>
					Version {v.version}{v.version === data.problem.currentVersion ? ' (current)' : ''}
				</option>
			{/each}
		</select>
	</label>
	<p class="dim">
		Test runs aren't submissions. They don't lock the version, and they're deleted after an hour.
	</p>
</div>

<section class="card" id="code">
	<h2>Run code</h2>
	{#if data.opened}
		<p class="dim">
			{#if data.opened.source === null}
				<span class="mono">{data.opened.name}</span> is {formatSize(data.opened.sourceSize)}, too
				big to open here.
			{:else}
				Opened <span class="mono">{data.opened.name}</span>.
			{/if}
		</p>
	{/if}
	{#if form && 'runError' in form}<p class="error" role="alert">{form.runError}</p>{/if}
	{#if form && 'saveError' in form}<p class="error" role="alert">{form.saveError}</p>{/if}
	<form method="POST" action="?/run" use:enhance={submitting}>
		<input type="hidden" name="version" value={version} />
		{#if label}<input type="hidden" name="label" value={label} />{/if}
		<div class="editor">
			<CodeBox languages={data.languages} maxBytes={data.maxKb * 1024} bind:language bind:source />
		</div>
		<div class="actions">
			<button class="btn primary" disabled={busy || data.runs === null}>Run on every test</button>
			<details class="save">
				<summary>Save as a solution</summary>
				<div class="save-fields">
					<label class="field">
						<span>File name</span>
						<input
							name="name"
							placeholder="solution.py"
							maxlength="100"
							value={form && 'name' in form ? form.name : ''}
						/>
					</label>
					<label class="field">
						<span>Should get</span>
						<select name="expected">
							{#each EXPECTED_VERDICTS as v (v)}
								<option value={v} selected={form && 'expected' in form && form.expected === v}>
									{VERDICT_NAMES[v]}
								</option>
							{/each}
						</select>
					</label>
					<button class="btn" formaction="?/saveSolution" disabled={busy}>Save</button>
				</div>
			</details>
		</div>
	</form>
</section>

<section>
	<div class="head">
		<h2>Solutions</h2>
		{#if data.solutions.length}
			<form method="POST" action="?/runSolutions" use:enhance={submitting}>
				<input type="hidden" name="version" value={version} />
				<button class="btn" disabled={busy || data.runs === null}>Run them all</button>
			</form>
		{/if}
	</div>
	{#if form && 'solutionError' in form}<p class="error" role="alert">{form.solutionError}</p>{/if}
	{#if data.solutions.length}
		<div class="table-wrap">
			<table class="table">
				<thead>
					<tr><th>Solution</th><th>Language</th><th>Should get</th><th>Last run</th><th></th></tr>
				</thead>
				<tbody>
					{#each data.solutions as s (s.id)}
						{@const r = latest.get(s.id)}
						<tr>
							<td class="mono">
								<a
									href="?solution={s.id}#code"
									aria-current={data.opened?.id === s.id || undefined}
								>
									{s.name}
								</a>
							</td>
							<td>{s.language}</td>
							<td><VerdictTag verdict={s.expected} /></td>
							<td>
								{#if !r}
									<span class="dim">Not run</span>
								{:else if r.state !== 'done'}
									<a href="?run={r.id}">{stateLabel(r.state)}</a>
								{:else}
									<a href="?run={r.id}" class="result">
										<VerdictTag verdict={r.verdict} />
										<span class="num dim">{r.timeMs ?? 0} ms, v{r.version}</span>
									</a>
									{#if r.verdict !== s.expected}<strong class="mismatch">Doesn't match</strong>{/if}
								{/if}
							</td>
							<td class="row-actions">
								<form method="POST" action="?/runSolutions" use:enhance={submitting}>
									<input type="hidden" name="version" value={version} />
									<input type="hidden" name="solution" value={s.id} />
									<button class="link-btn" disabled={busy || data.runs === null}>Run</button>
								</form>
								<form
									method="POST"
									action="?/deleteSolution"
									use:enhance={({ cancel }) => {
										if (!confirm(`Delete ${s.name}?`)) return cancel();
										return submitting();
									}}
								>
									<input type="hidden" name="id" value={s.id} />
									<button class="link-btn danger">Delete</button>
								</form>
							</td>
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
	{:else}
		<p class="dim">
			None yet. Packages bring theirs from <code>submissions/</code>, or save one from the code box.
		</p>
	{/if}
</section>

{#if data.runs?.length}
	<section>
		<h2>Runs in the last hour</h2>
		<div class="table-wrap">
			<table class="table">
				<thead>
					<tr><th>Started</th><th>Code</th><th>Version</th><th>Result</th><th>Slowest</th></tr>
				</thead>
				<tbody>
					{#each data.runs as r (r.id)}
						<tr class:selected={data.detail?.id === r.id}>
							<td class="num"><a href="?run={r.id}">{formatTime(r.createdAt)}</a></td>
							<td class="mono">{r.label}</td>
							<td class="num">{r.version}</td>
							<td>
								{#if r.state === 'done'}<VerdictTag verdict={r.verdict} />{:else}
									<span class="pending">{stateLabel(r.state)}</span>
									{#if r.progress}
										<span class="minibar" aria-hidden="true">
											<span style:width="{done(r.progress) * 100}%"></span>
										</span>
									{/if}
								{/if}
							</td>
							<td class="num">{r.state === 'done' ? `${r.timeMs ?? 0} ms` : ''}</td>
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
	</section>
{/if}

{#if data.detail}
	{@const d = data.detail}
	<section class="detail" id="run">
		<div class="head">
			<h2><span class="mono">{d.label}</span> on version {d.version}</h2>
			{#if d.state === 'done'}
				<VerdictTag verdict={d.verdict} />
			{:else}<span class="pending">{stateLabel(d.state)}</span>{/if}
		</div>
		<p class="dim">{d.language}, started {formatTime(d.createdAt)}</p>
		{#if d.expected && d.state === 'done' && d.verdict !== d.expected}
			<p class="error">
				This solution should get {VERDICT_NAMES[d.expected as keyof typeof VERDICT_NAMES] ??
					d.expected}.
			</p>
		{/if}
		{#if d.judgeMessage}<p class="error">Judging Error: {d.judgeMessage}</p>{/if}
		{#if d.slowestMs !== null && d.limitMs !== null}
			<p>
				Slowest test: <span class="num">{d.slowestMs} ms</span> of a
				<span class="num">{d.limitMs} ms</span> limit in this language.
				{#if d.suggestMs}A limit of at least <span class="num">{d.suggestMs} ms</span> would leave headroom.{/if}
			</p>
		{/if}
		{#if d.compileOutput}
			<h3>Compiler output</h3>
			<pre class="block">{d.compileOutput}</pre>
		{/if}
		{#if d.tests.length}
			<TestResults tests={d.tests} fileBase="{base}/{d.id}" interactive={d.interactive} />
		{/if}
		<details>
			<summary>Code</summary>
			<pre class="block">{d.source}</pre>
			{#if d.sourceCut}
				<p class="dim">This shows the start. The whole file is {formatSize(d.sourceSize)}.</p>
			{/if}
		</details>
	</section>
{/if}

<style>
	section {
		margin-top: 1.5rem;
	}
	.minibar {
		display: inline-block;
		vertical-align: middle;
		width: 6rem;
		height: 0.5rem;
		margin-left: 0.5rem;
		border: var(--outline-w) solid var(--edge);
		border-radius: 999px;
		background: var(--surface-sunk);
		overflow: hidden;
	}
	.minibar span {
		display: block;
		height: 100%;
		background: var(--verdict-pending);
		transition: width 650ms linear;
	}
	.version {
		align-items: end;
		gap: 1rem;
		margin-bottom: 1rem;
		flex-wrap: wrap;
	}
	.version .field {
		margin-bottom: 0;
	}
	.version p {
		margin: 0 0 0.5rem;
	}
	.head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 1rem;
		flex-wrap: wrap;
	}
	.editor {
		--editor-height: clamp(18rem, 50dvh, 40rem);
	}
	.actions {
		display: flex;
		gap: 1rem;
		align-items: start;
		flex-wrap: wrap;
		margin-top: 0.75rem;
	}
	.save summary {
		cursor: pointer;
		padding: 0.5rem 0;
	}
	.save-fields {
		display: flex;
		gap: 0.75rem;
		align-items: end;
		flex-wrap: wrap;
		margin-top: 0.5rem;
	}
	.save-fields .field {
		margin-bottom: 0;
	}
	.result {
		display: inline-flex;
		gap: 0.5rem;
		align-items: center;
		text-decoration: none;
	}
	.mismatch {
		color: var(--danger);
		margin-left: 0.5rem;
	}
	.row-actions {
		display: flex;
		gap: 0.75rem;
	}
	.row-actions .danger {
		color: var(--danger);
	}
	.pending {
		color: var(--sky);
	}
	tr.selected td {
		background: var(--surface-sunk);
	}
	.detail .head h2 {
		margin: 0;
	}
	.block {
		background: var(--surface-sunk);
		border-radius: var(--radius);
		padding: 0.75rem;
		max-height: 24rem;
		overflow: auto;
		font-size: 0.8rem;
		white-space: pre-wrap;
	}
</style>
