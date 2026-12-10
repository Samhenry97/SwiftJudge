<script lang="ts">
	import { enhance } from '$app/forms';
	import DiffView from '#lib/components/DiffView.svelte';
	import VerdictTag from '#lib/components/VerdictTag.svelte';
	import { formatTime } from '#lib/format.ts';
	import { VERDICTS, VERDICT_NAMES } from '#lib/verdicts.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	const s = $derived(data.sub);
	const base = $derived(`/c/${data.contest.slug}/judge/s/${s.id}/file`);
	let open = $state<number | null>(null);
	let verdict = $state('');
	$effect.pre(() => {
		verdict = s.verdict ?? 'AC';
	});

	const REASON: Record<string, string> = {
		judged: 'Judged',
		rejudge: 'Rejudged',
		confirm: 'Confirmed',
		override: 'Changed'
	};
	const SIGNALS: Record<number, string> = {
		6: 'SIGABRT',
		8: 'SIGFPE',
		9: 'SIGKILL',
		11: 'SIGSEGV',
		25: 'SIGXFSZ'
	};
</script>

<svelte:head><title>Submission · {data.contest.name}</title></svelte:head>

{#if form?.error}<p class="error" role="alert">{form.error}</p>{/if}
{#if form?.done}<p class="notice" role="status">{form.done}</p>{/if}

<div class="head">
	<div>
		<h1>{data.letter ?? '?'}: {data.title ?? 'Unknown problem'}</h1>
		<p class="dim">
			{data.team} · {data.language} · {formatTime(s.createdAt)} · problem version {s.version}
			{#if s.afterContest}· <span class="tag">After contest</span>{/if}
		</p>
	</div>
	<div class="verdict">
		<VerdictTag verdict={s.verdict} published={s.published} state={s.state} />
		{#if s.timeMs !== null}<span class="dim">
				{s.timeMs} ms, {Math.round((s.memoryKb ?? 0) / 1024)} MB
			</span>{/if}
	</div>
</div>

<section class="card review">
	{#if s.claimedByName && !s.mine}
		<p>{s.claimedByName} is reviewing this one.</p>
		<form
			method="POST"
			action="?/claim"
			use:enhance={({ cancel }) => {
				if (!confirm(`Take this over from ${s.claimedByName}?`)) cancel();
			}}
		>
			<input type="hidden" name="takeOver" value="yes" />
			<button class="btn small">Take over</button>
		</form>
	{:else if s.mine}
		<p>You are reviewing this one.</p>
		<form method="POST" action="?/release" use:enhance>
			<button class="btn small">Release</button>
		</form>
	{:else if s.state === 'done'}
		<form method="POST" action="?/claim" use:enhance>
			<button class="btn small">Review this</button>
		</form>
	{/if}

	{#if s.state === 'done'}
		<form method="POST" action="?/decide" use:enhance class="decide">
			<input type="hidden" name="rowVersion" value={s.rowVersion} />
			<label class="field">
				<span>Verdict</span>
				<select name="verdict" bind:value={verdict}>
					{#each VERDICTS as v (v)}<option value={v}>{VERDICT_NAMES[v]}</option>{/each}
				</select>
			</label>
			<label class="field grow">
				<span>Note for the team</span>
				<input name="note" maxlength="2000" value={s.note ?? ''} placeholder="Optional" />
			</label>
			<button class="btn primary">
				{verdict === s.verdict ? (s.published ? 'Save note' : 'Confirm') : 'Change verdict'}
			</button>
		</form>
		<form method="POST" action="?/rejudge" use:enhance>
			<button class="btn small">Rejudge</button>
		</form>
	{:else}
		<p class="dim">Still being judged.</p>
	{/if}
</section>

{#if s.judgeMessage}
	<p class="error">Judging Error: {s.judgeMessage}</p>
{/if}
{#if s.compileOutput}
	<h2>Compiler output</h2>
	<pre class="block">{s.compileOutput}</pre>
{/if}

<p>
	<a href="{base}/0/source?download">Download source</a>
	<span class="dim">({data.sourceName}, {s.sourceSize} bytes)</span>
</p>

{#if data.tests.length}
	<h2>Tests</h2>
	<div class="table-wrap">
		<table class="table">
			<thead>
				<tr>
					<th>#</th><th>Test</th><th>Verdict</th><th>CPU</th><th>Wall</th><th>Memory</th><th>
						Exit
					</th><th></th>
				</tr>
			</thead>
			<tbody>
				{#each data.tests as t (t.ord)}
					<tr>
						<td class="num">{t.ord}</td>
						<td class="mono">
							{t.name ?? ''}{#if t.isSample}
								<span class="tag">Sample</span>{/if}
						</td>
						<td>
							{#if t.skipped}<span class="dim">Skipped</span>{:else}<VerdictTag
									verdict={t.verdict}
								/>{/if}
						</td>
						<td class="num">
							{t.timeMs} ms
							{#if t.slowerTimeMs !== null}<span
									class="dim"
									title="Ran twice because it was near the limit"
								>
									(rerun, other run {t.slowerTimeMs} ms)
								</span>{/if}
						</td>
						<td class="num">{t.wallMs} ms</td>
						<td class="num">{Math.round(t.memoryKb / 1024)} MB</td>
						<td class="num">
							{t.signal ? (SIGNALS[t.signal] ?? `signal ${t.signal}`) : (t.exitCode ?? '')}
						</td>
						<td>
							{#if t.verdict !== 'AC' && !t.skipped}
								<button
									class="link-btn"
									type="button"
									onclick={() => (open = open === t.ord ? null : t.ord)}
								>
									{open === t.ord ? 'Hide' : 'Details'}
								</button>
							{/if}
						</td>
					</tr>
					{#if open === t.ord}
						<tr>
							<td colspan="8" class="detail">
								{#if t.message}<p><strong>Checker:</strong> {t.message}</p>{/if}
								{#if t.stderr}<p><strong>stderr</strong></p>
									<pre class="block">{t.stderr}</pre>{/if}
								<p>
									<a href="{base}/{t.ord}/input?download">Input</a> ·
									<a href="{base}/{t.ord}/answer?download">Expected</a>
									{#if t.hasOutput}· <a href="{base}/{t.ord}/output?download">Output</a>{/if}
									{#if t.outputTruncated}<span class="dim">
											(output was cut at {Math.round(t.outputBytes / 1024)} KB)
										</span>{/if}
								</p>
								<DiffView
									answerUrl="{base}/{t.ord}/answer"
									outputUrl={t.hasOutput ? `${base}/${t.ord}/output` : null}
								/>
							</td>
						</tr>
					{/if}
				{/each}
			</tbody>
		</table>
	</div>
{/if}

{#if data.history.length}
	<h2>History</h2>
	<ul class="history">
		{#each data.history as h, i (i)}
			<li>
				<span class="num">{formatTime(h.at)}</span>
				{REASON[h.reason] ?? h.reason}
				{#if h.from}{h.from} to{/if}
				{h.to}{h.toPublished ? '' : ' (held)'}
				{#if h.by}by {h.by}{/if}
				{#if h.note}: "{h.note}"{/if}
			</li>
		{/each}
	</ul>
{/if}

<style>
	.head {
		display: flex;
		justify-content: space-between;
		gap: 1rem;
		flex-wrap: wrap;
		align-items: start;
	}
	h1 {
		margin-bottom: 0.25rem;
	}
	.verdict {
		display: grid;
		justify-items: end;
		gap: 0.25rem;
		font-size: 1.1rem;
	}
	.review {
		margin: 1rem 0 1.5rem;
		display: grid;
		gap: 0.75rem;
	}
	.review p {
		margin: 0;
	}
	.decide {
		display: flex;
		gap: 0.75rem;
		align-items: end;
		flex-wrap: wrap;
	}
	.decide .field {
		margin-bottom: 0;
	}
	.grow {
		flex: 1;
		min-width: 14rem;
	}
	.block {
		background: var(--surface-sunk);
		border-radius: var(--radius);
		padding: 0.75rem;
		max-height: 20rem;
		overflow: auto;
		font-size: 0.8rem;
		white-space: pre-wrap;
	}
	.detail {
		background: var(--surface);
	}
	.history {
		padding-left: 1.2rem;
	}
</style>
