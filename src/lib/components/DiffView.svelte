<script lang="ts">
	/**
	 * Expected answer and team output side by side, with whitespace shown, jumping to the first
	 * difference (PLAN.md section 4.6). Large files load in pieces.
	 */
	type Props = { answerUrl: string; outputUrl: string | null; input?: string | null };
	let { answerUrl, outputUrl }: Props = $props();

	type Side = { text: string; size: number; loaded: number };
	let answer = $state<Side | null>(null);
	let output = $state<Side | null>(null);
	let error = $state('');
	let showSame = $state(true);

	async function load(url: string, prev: Side | null): Promise<Side> {
		const offset = prev?.loaded ?? 0;
		const res = await fetch(`${url}?offset=${offset}`);
		if (!res.ok) throw new Error(res.status === 404 ? 'missing' : String(res.status));
		const buf = new Uint8Array(await res.arrayBuffer());
		const size = Number(res.headers.get('x-total-size')) || buf.byteLength;
		// Bytes, decoded as UTF-8. A piece can split a character, which only shows at the cut.
		const text = new TextDecoder().decode(buf);
		return { text: (prev?.text ?? '') + text, size, loaded: offset + buf.byteLength };
	}

	$effect(() => {
		error = '';
		answer = null;
		output = null;
		load(answerUrl, null)
			.then((a) => (answer = a))
			.catch(() => (error = "Couldn't load the expected answer."));
		if (outputUrl)
			load(outputUrl, null)
				.then((o) => (output = o))
				.catch(() => (error = "Couldn't load the team's output."));
	});

	async function more() {
		if (answer && answer.loaded < answer.size) answer = await load(answerUrl, answer);
		if (outputUrl && output && output.loaded < output.size) output = await load(outputUrl, output);
	}

	/** Spaces as dots, tabs as arrows, and the line end marked, so whitespace differences show. */
	const show = (line: string | undefined) =>
		line === undefined ? '' : line.replace(/\r/g, '␍').replace(/ /g, '·').replace(/\t/g, '→');

	const rows = $derived.by(() => {
		if (!answer) return [];
		const a = answer.text.split('\n');
		const o = (output?.text ?? '').split('\n');
		const n = Math.max(a.length, o.length);
		const out: { n: number; a: string | undefined; o: string | undefined; same: boolean }[] = [];
		for (let i = 0; i < n && i < 20_000; i++) {
			out.push({ n: i + 1, a: a[i], o: o[i], same: a[i] === o[i] });
		}
		return out;
	});
	const first = $derived(rows.find((r) => !r.same)?.n ?? null);

	let box: HTMLDivElement | undefined = $state();
	function jump() {
		box?.querySelector(`[data-line="${first}"]`)?.scrollIntoView({ block: 'center' });
	}
	const partial = $derived(
		(answer && answer.loaded < answer.size) || (output && output.loaded < output.size)
	);
</script>

{#if error}
	<p class="error">{error}</p>
{:else if !answer}
	<p class="dim">Loading...</p>
{:else}
	<div class="row bar">
		{#if first !== null}
			<button class="btn small" type="button" onclick={jump}>Jump to line {first}</button>
		{:else}
			<span class="dim">No differences in what's loaded.</span>
		{/if}
		<label class="check">
			<input type="checkbox" bind:checked={showSame} /> Show matching lines
		</label>
		{#if partial}
			<button class="btn small" type="button" onclick={more}>Load more</button>
		{/if}
		<span class="dim">· is a space, → a tab, ␍ a carriage return</span>
	</div>
	<div class="diff" bind:this={box}>
		<div class="head">#</div>
		<div class="head">Expected</div>
		<div class="head">Output</div>
		{#each rows as r (r.n)}
			{#if showSame || !r.same || (first !== null && Math.abs(r.n - first) <= 3)}
				<div class="n" data-line={r.n}>{r.n}</div>
				<pre class:bad={!r.same}>{show(r.a)}{#if r.a === undefined}<span class="none"
							>(no line)</span
						>{/if}</pre>
				<pre class:bad={!r.same}>{show(r.o)}{#if r.o === undefined}<span class="none"
							>(no line)</span
						>{/if}</pre>
			{/if}
		{/each}
	</div>
{/if}

<style>
	.bar {
		gap: 0.75rem;
		flex-wrap: wrap;
		align-items: center;
		margin-bottom: 0.5rem;
	}
	.check {
		display: inline-flex;
		gap: 0.35rem;
		align-items: center;
	}
	.diff {
		display: grid;
		grid-template-columns: auto 1fr 1fr;
		max-height: 32rem;
		overflow: auto;
		border: var(--outline);
		border-radius: var(--radius);
		font-family: var(--font-mono);
		font-size: 0.8rem;
	}
	.head {
		position: sticky;
		top: 0;
		background: var(--surface-sunk);
		font-weight: 700;
		padding: 0.25rem 0.5rem;
		font-family: var(--font-body);
	}
	.n {
		color: var(--text-dim);
		text-align: right;
		padding: 0 0.5rem;
		user-select: none;
	}
	pre {
		margin: 0;
		padding: 0 0.5rem;
		white-space: pre-wrap;
		word-break: break-all;
		border-left: 1px solid var(--line);
	}
	pre.bad {
		background: var(--danger-fill);
	}
	.none {
		color: var(--text-dim);
		font-style: italic;
	}
</style>
