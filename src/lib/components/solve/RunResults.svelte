<script lang="ts">
	/** Results of a sample run or custom input: output, stderr, time and memory for each input. */
	import Transcript from '../Transcript.svelte';
	import VerdictTag from '../VerdictTag.svelte';

	type Result = {
		label: string;
		verdict: string;
		message?: string;
		timeMs: number;
		memoryKb: number;
		exitCode: number;
		signal: number;
		stdout: string;
		stdoutTruncated?: boolean;
		stderr: string;
		input: string | null;
		expected: string | null;
		transcript?: { from: 's' | 'i'; text: string }[];
		transcriptTruncated?: boolean;
	};
	type Props = {
		run: { compile: { ok: boolean; output: string }; results: Result[] };
		interactive?: boolean;
	};
	let { run, interactive = false }: Props = $props();

	/** Lines of the output, each marked if it differs from the expected line. */
	function compare(got: string, want: string) {
		const g = got.replace(/\s+$/, '').split('\n');
		const w = want.replace(/\s+$/, '').split('\n');
		return g.map((line, i) => ({ line, bad: line.trimEnd() !== (w[i] ?? '').trimEnd() }));
	}
</script>

{#if !run.compile.ok}
	<section class="result">
		<h3><VerdictTag verdict="CE" published={true} state="done" /> Didn't compile</h3>
		<pre>{run.compile.output || 'No compiler output.'}</pre>
	</section>
{:else}
	{#if run.compile.output}
		<details class="warnings">
			<summary>Compiler warnings</summary>
			<pre>{run.compile.output}</pre>
		</details>
	{/if}
	{#each run.results as r, i (i)}
		<section class="result">
			<h3>
				{r.label}
				{#if r.verdict}<VerdictTag verdict={r.verdict} published={true} state="done" />{/if}
				<span class="dim stats">
					{r.timeMs} ms · {Math.round(r.memoryKb / 1024)} MB
					{#if r.exitCode}· exit code {r.exitCode}{/if}
					{#if r.signal}· signal {r.signal}{/if}
				</span>
			</h3>
			{#if r.message}<p class="dim">{r.message}</p>{/if}
			{#if interactive}
				<Transcript
					chunks={r.transcript ?? []}
					truncated={r.transcriptTruncated}
					who="Your program"
				/>
			{:else if r.expected !== null}
				<div class="io">
					<div>
						<span class="label">Your output</span>
						<pre>{#each compare(r.stdout, r.expected) as l, n (n)}<span class:bad={l.bad}
									>{l.line}</span
								>{'\n'}{/each}</pre>
					</div>
					<div>
						<span class="label">Expected</span>
						<pre>{r.expected}</pre>
					</div>
				</div>
			{:else}
				<span class="label">Output</span>
				<pre>{r.stdout || '(nothing)'}</pre>
			{/if}
			{#if r.stdoutTruncated}<p class="dim">The output was cut short.</p>{/if}
			{#if r.stderr}
				<span class="label">stderr</span>
				<pre class="err">{r.stderr}</pre>
			{/if}
		</section>
	{/each}
{/if}

<style>
	.result h3 {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.5rem;
		font-size: 1rem;
		margin: 1rem 0 0.4rem;
	}
	.stats {
		font-weight: 400;
		font-size: 0.85rem;
	}
	.io {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(14rem, 1fr));
		gap: 0.75rem;
	}
	.label {
		font-size: 0.8rem;
		font-weight: 600;
		color: var(--text-dim);
	}
	pre {
		margin: 0.2rem 0 0.5rem;
		padding: 0.5rem 0.75rem;
		background: var(--surface-sunk);
		border-radius: var(--radius);
		font-family: var(--font-mono);
		font-size: 0.85rem;
		max-height: 20rem;
		overflow: auto;
	}
	.bad {
		background: color-mix(in srgb, var(--coral) 22%, transparent);
	}
	.err {
		color: var(--text-dim);
	}
	.warnings {
		margin-top: 1rem;
	}
</style>
