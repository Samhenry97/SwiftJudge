<script lang="ts" module>
	/** One test's result, as the judge pages and the problem's Test tab show it. */
	export type TestRow = {
		ord: number;
		name: string | null;
		isSample: boolean | null;
		verdict: string | null;
		timeMs: number | null;
		wallMs: number | null;
		memoryKb: number | null;
		exitCode: number | null;
		signal: number | null;
		slowerTimeMs: number | null;
		skipped: boolean | null;
		message: string | null;
		stderr: string | null;
		hasOutput: boolean;
		outputTruncated: boolean | null;
		outputBytes: number | null;
	};
</script>

<script lang="ts">
	/**
	 * Per-test verdicts, times and memory, with a diff of expected and actual output for failing
	 * tests. `fileBase` serves `<fileBase>/<ord>/input`, `answer` and `output`, with `?offset=` for
	 * pieces and `?download` for the whole file. For an interactive problem, `output` is the
	 * transcript instead.
	 */
	import DiffView from './DiffView.svelte';
	import Transcript from './Transcript.svelte';
	import VerdictTag from './VerdictTag.svelte';

	let {
		tests,
		fileBase,
		interactive = false
	}: { tests: TestRow[]; fileBase: string; interactive?: boolean } = $props();
	let open = $state<number | null>(null);

	const SIGNALS: Record<number, string> = {
		6: 'SIGABRT',
		8: 'SIGFPE',
		9: 'SIGKILL',
		11: 'SIGSEGV',
		25: 'SIGXFSZ'
	};
</script>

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
			{#each tests as t (t.ord)}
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
						{t.timeMs ?? 0} ms
						{#if t.slowerTimeMs !== null}<span
								class="dim"
								title="Ran twice because it was near the limit"
							>
								(rerun, other run {t.slowerTimeMs} ms)
							</span>{/if}
					</td>
					<td class="num">{t.wallMs ?? 0} ms</td>
					<td class="num">{Math.round((t.memoryKb ?? 0) / 1024)} MB</td>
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
							{#if t.message}<p>
									<strong>{interactive ? 'Interactor' : 'Checker'}:</strong>
									{t.message}
								</p>{/if}
							{#if t.stderr}<p><strong>stderr</strong></p>
								<pre class="block">{t.stderr}</pre>{/if}
							<p>
								<a href="{fileBase}/{t.ord}/input?download">Input</a> ·
								<a href="{fileBase}/{t.ord}/answer?download">Expected</a>
								{#if t.hasOutput}· <a href="{fileBase}/{t.ord}/output?download">
										{interactive ? 'Transcript' : 'Output'}
									</a>{/if}
								{#if t.outputTruncated}<span class="dim">
										(output was cut at {Math.round((t.outputBytes ?? 0) / 1024)} KB)
									</span>{/if}
							</p>
							{#if interactive}
								{#if t.hasOutput}
									<Transcript url="{fileBase}/{t.ord}/output?download" who="Program" />
								{:else}
									<p class="dim">No transcript for this test.</p>
								{/if}
							{:else}
								<DiffView
									answerUrl="{fileBase}/{t.ord}/answer"
									outputUrl={t.hasOutput ? `${fileBase}/${t.ord}/output` : null}
								/>
							{/if}
						</td>
					</tr>
				{/if}
			{/each}
		</tbody>
	</table>
</div>

<style>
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
</style>
