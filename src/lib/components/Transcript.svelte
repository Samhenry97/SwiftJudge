<script lang="ts">
	/**
	 * An interactive exchange (PLAN.md section 7.1), one line per message, marked with who sent it.
	 * Pass the chunks, or a URL that returns `{ transcript, truncated }`.
	 */
	type Chunk = { from: 's' | 'i'; text: string };
	type Props = {
		chunks?: Chunk[];
		truncated?: boolean;
		url?: string;
		/** What to call the submission's side: "Your program" for teams, "Team" for judges. */
		who?: string;
	};
	let { chunks, truncated = false, url, who = 'Program' }: Props = $props();

	let loaded = $state<{ transcript: Chunk[]; truncated: boolean } | null>(null);
	let error = $state('');

	$effect(() => {
		if (!url) return;
		loaded = null;
		error = '';
		fetch(url)
			.then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
			.then((j) => (loaded = j as { transcript: Chunk[]; truncated: boolean }))
			.catch(() => (error = "Couldn't load the transcript."));
	});

	const all = $derived(url ? (loaded?.transcript ?? null) : (chunks ?? []));
	const cut = $derived(url ? !!loaded?.truncated : truncated);

	/** Lines in order, so a chunk with several lines shows as several rows. */
	const lines = $derived.by(() => {
		const out: { from: 's' | 'i'; text: string }[] = [];
		for (const c of all ?? []) {
			const parts = c.text.split('\n');
			if (parts.at(-1) === '') parts.pop();
			for (const p of parts) out.push({ from: c.from, text: p });
			if (out.length > 5000) break;
		}
		return out;
	});
</script>

{#if error}
	<p class="error">{error}</p>
{:else if all === null}
	<p class="dim">Loading...</p>
{:else if !lines.length}
	<p class="dim">Nothing was sent either way.</p>
{:else}
	<div class="transcript">
		{#each lines as l, i (i)}
			<span class="who {l.from}">{l.from === 's' ? who : 'Interactor'}</span>
			<pre class={l.from}>{l.text}</pre>
		{/each}
	</div>
	{#if cut}<p class="dim">The transcript was cut short here.</p>{/if}
{/if}

<style>
	.transcript {
		display: grid;
		grid-template-columns: auto 1fr;
		max-height: 32rem;
		overflow: auto;
		border: var(--outline);
		border-radius: var(--radius);
		font-size: 0.8rem;
	}
	.who {
		padding: 0.1rem 0.5rem;
		color: var(--text-dim);
		font-weight: 600;
		border-right: 1px solid var(--line);
	}
	.who.s {
		color: var(--sky);
	}
	pre {
		margin: 0;
		padding: 0.1rem 0.5rem;
		font-family: var(--font-mono);
		white-space: pre-wrap;
		word-break: break-all;
	}
	pre.i {
		background: var(--surface-sunk);
	}
	.who.i {
		background: var(--surface-sunk);
	}
</style>
