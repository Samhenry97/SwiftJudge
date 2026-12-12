<script lang="ts">
	/**
	 * Where you write and send code: language, editor, upload, submit, and runs on samples or your
	 * own input (PLAN.md section 8). Run and Submit sit together under the editor. The input they
	 * run on folds away below. The page provides `?/submit` and `?/run` actions.
	 */
	import { enhance } from '$app/forms';
	import { onMount, untrack, type ComponentProps, type Snippet } from 'svelte';
	import CodeBox from '../CodeBox.svelte';
	import RunResults from './RunResults.svelte';

	type Language = {
		id: string;
		name: string;
		version: string;
		editorMode: string;
		extensions: string[];
		notes: string;
		timeLimitMs: number;
		memoryLimitMb: number;
	};
	type Props = {
		languages: Language[];
		samples: { ord: number; input: string | null }[];
		interactive?: boolean;
		/** Keeps unsent code in this browser, per problem and language. */
		storageKey: string;
		/** The page's action result. */
		form: Record<string, unknown> | null | undefined;
		/**
		 * The problem's own limits, so a language's limits only show when they differ, and the
		 * largest source file.
		 */
		limits: { timeMs: number; memoryMb: number; sourceKb: number };
		/** Shown under Submit: the result of the latest submission. */
		result?: Snippet;
	};
	let {
		languages,
		samples,
		interactive = false,
		storageKey,
		form,
		limits,
		result
	}: Props = $props();

	let language = $state('');
	let source = $state('');
	let input = $state('');
	let busy = $state<'' | 'run' | 'submit'>('');
	let slow = $state(false);
	/** What you last typed in the input box, kept while you look at a sample. */
	let custom = $state('');
	let inputOpen = $state(true);

	const lang = $derived(languages.find((l) => l.id === language));
	const maxBytes = $derived(limits.sourceKb * 1024);
	const bytes = $derived(new TextEncoder().encode(source).byteLength);
	const tooBig = $derived(bytes > maxBytes);
	/** Set when the code is too big to keep in this browser. */
	let unsaved = $state(false);
	const codeKey = (id: string) => `sj:code:${storageKey}:${id}`;

	/**
	 * The storageKey the editor holds code for. Moving to another problem reuses this component,
	 * so a new key loads that problem's draft, and nothing saves until it has.
	 */
	let loaded = '';
	$effect(() => {
		const key = storageKey;
		if (key === loaded) return;
		untrack(() => {
			const saved = localStorage.getItem('sj:lang');
			language = languages.some((l) => l.id === saved) ? saved! : (languages[0]?.id ?? '');
			source = localStorage.getItem(codeKey(language)) ?? '';
			// Start with the first sample in the box, so Run works right away.
			input = samples.find((s) => s.input !== null)?.input ?? '';
			custom = '';
			unsaved = false;
		});
		loaded = key;
	});

	onMount(() => {
		inputOpen = localStorage.getItem('sj:input-open') !== '0';
	});

	/** Which sample is in the input box, or -1 for your own input. */
	const picked = $derived(samples.findIndex((s) => s.input !== null && s.input === input));

	function typed() {
		if (picked < 0) custom = input;
	}
	function toggled(e: Event) {
		inputOpen = (e.currentTarget as HTMLDetailsElement).open;
		localStorage.setItem('sj:input-open', inputOpen ? '1' : '0');
	}

	/**
	 * Keeps a draft in this browser. Browsers hold about 5 MB per site, so drafts over KEEP_CHARS
	 * aren't kept, and neither is one the browser turns down.
	 */
	const KEEP_CHARS = 1024 * 1024;
	function keep(key: string, text: string) {
		try {
			if (!text) localStorage.removeItem(key);
			else if (text.length > KEEP_CHARS) {
				localStorage.removeItem(key);
				return false;
			} else localStorage.setItem(key, text);
			return true;
		} catch {
			return false;
		}
	}

	// Save as you type, so a reload or a switch of language doesn't lose work.
	$effect(() => {
		if (!language || loaded !== storageKey) return;
		const key = codeKey(language);
		const text = source;
		const t = setTimeout(() => (unsaved = !keep(key, text)), 400);
		return () => clearTimeout(t);
	});

	function switchLanguage(next: string) {
		if (source) keep(codeKey(language), source);
		language = next;
		localStorage.setItem('sj:lang', next);
		source = localStorage.getItem(codeKey(next)) ?? '';
	}

	/** A language's own limits, when they differ from the problem's. */
	const ownLimits = $derived.by(() => {
		if (!lang) return '';
		const out = [];
		if (lang.timeLimitMs !== limits.timeMs) out.push(`${lang.timeLimitMs / 1000}s`);
		if (lang.memoryLimitMb !== limits.memoryMb) out.push(`${lang.memoryLimitMb} MB`);
		return out.length ? `${lang.name} gets ${out.join(' and ')}` : '';
	});

	const run = $derived(form?.run as ComponentProps<typeof RunResults>['run'] | undefined);
	const retryAfterS = $derived(Number(form?.retryAfterS) || 0);
	// Rate limit messages become a countdown on the button, so only other errors show as text.
	const error = $derived(retryAfterS ? '' : ((form?.error ?? '') as string));
	const runError = $derived(retryAfterS ? '' : ((form?.runError ?? '') as string));

	// When Submit and Run open again, as clock times. Limits count per problem, so each deadline
	// keeps the key it came from and a switch of problem drops it.
	let submitUntil = $state({ key: '', at: 0 });
	let runUntil = $state({ key: '', at: 0 });
	let now = $state(Date.now());

	$effect(() => {
		const at = Date.now();
		const cooldown = Number(form?.cooldownS) || 0;
		if (cooldown) submitUntil = { key: storageKey, at: at + cooldown * 1000 };
		if (!retryAfterS) return;
		const until = { key: storageKey, at: at + retryAfterS * 1000 };
		if (form?.runError) runUntil = until;
		else submitUntil = until;
	});

	const left = (u: { key: string; at: number }) =>
		u.key === storageKey ? Math.max(0, Math.ceil((u.at - now) / 1000)) : 0;
	const submitWait = $derived(left(submitUntil));
	const runWait = $derived(left(runUntil));

	// Tick only while something is counting down.
	$effect(() => {
		if (!submitWait && !runWait) return;
		const t = setInterval(() => (now = Date.now()), 250);
		return () => clearInterval(t);
	});

	const clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
</script>

<form
	method="POST"
	action="?/submit"
	class="solve"
	use:enhance={({ action }) => {
		busy = action.search.includes('run') ? 'run' : 'submit';
		slow = false;
		const timer = setTimeout(() => (slow = true), 3000);
		return async ({ update }) => {
			clearTimeout(timer);
			await update({ reset: false });
			busy = '';
		};
	}}
>
	<CodeBox
		{languages}
		{language}
		bind:source
		{maxBytes}
		onpick={switchLanguage}
		note={ownLimits}
		warning={unsaved ? "Code this big isn't saved in your browser." : ''}
	/>

	<div class="row actions">
		<button
			class="btn"
			formaction="?/run"
			name="which"
			value="input"
			disabled={!!busy || !!runWait || !source.trim() || tooBig}
			title={picked >= 0 ? `Run on sample ${picked + 1}` : 'Run on your input'}
		>
			{#if busy === 'run'}Running...
			{:else if runWait}Run again in {clock(runWait)}
			{:else}Run{/if}
		</button>
		{#if samples.length}
			<button
				class="btn"
				formaction="?/run"
				name="which"
				value="all"
				disabled={!!busy || !!runWait || !source.trim() || tooBig}
			>
				Run all samples
			</button>
		{/if}
		{#if busy && slow}<span class="dim small" role="status">Starting a judge...</span>{/if}
		<button
			class="btn primary submit"
			disabled={!!busy || !!submitWait || !source.trim() || tooBig}
		>
			{#if busy === 'submit'}Submitting...
			{:else if submitWait}Submit again in {clock(submitWait)}
			{:else}Submit{/if}
		</button>
	</div>
	{#if error}<p class="error" role="alert">{error}</p>{/if}
	{#if runError}<p class="error" role="alert">{runError}</p>{/if}

	{@render result?.()}
	{#if run}<RunResults {run} {interactive} />{/if}

	<details class="input" open={inputOpen} ontoggle={toggled}>
		<summary>
			Input <span class="dim">· {picked >= 0 ? `Sample ${picked + 1}` : 'Your own'}</span>
		</summary>
		{#if samples.length}
			<div class="tabs" role="group" aria-label="Input to run">
				{#each samples as s, i (s.ord)}
					<button
						type="button"
						class:picked={picked === i}
						aria-pressed={picked === i}
						disabled={s.input === null}
						onclick={() => (input = s.input ?? '')}
					>
						Sample {i + 1}
					</button>
				{/each}
				<button
					type="button"
					class:picked={picked < 0}
					aria-pressed={picked < 0}
					onclick={() => (input = custom)}
				>
					Your own
				</button>
			</div>
		{/if}
		<label>
			<span class="sr-only">Input</span>
			<textarea
				name="input"
				bind:value={input}
				oninput={typed}
				rows="6"
				spellcheck="false"
				placeholder="Type an input"></textarea>
		</label>
		{#if interactive}<small class="dim">
				On interactive problems this goes to the interactor.
			</small>{/if}
	</details>
</form>

<style>
	.actions {
		gap: 0.5rem;
		align-items: center;
		flex-wrap: wrap;
		margin-top: 0.75rem;
	}
	.submit {
		margin-left: auto;
		min-width: 8rem;
	}
	.solve {
		--editor-height: clamp(22rem, 58dvh, 46rem);
	}
	.input {
		margin-top: 1.25rem;
		padding-top: 0.75rem;
		border-top: var(--outline-w) solid var(--line);
	}
	summary {
		cursor: pointer;
		font-weight: 650;
		margin-bottom: 0.5rem;
	}
	summary .dim {
		font-weight: 400;
	}
	.tabs {
		display: flex;
		flex-wrap: wrap;
		gap: 0.25rem;
		margin-bottom: calc(-1 * var(--outline-w));
	}
	.tabs button {
		font: inherit;
		font-size: 0.85rem;
		padding: 0.3rem 0.75rem;
		border: var(--outline);
		border-bottom: none;
		border-radius: var(--radius) var(--radius) 0 0;
		background: transparent;
		color: var(--text-dim);
		cursor: pointer;
	}
	.tabs button:hover:not(:disabled) {
		color: var(--text);
	}
	.tabs button:disabled {
		opacity: 0.5;
		cursor: default;
	}
	.tabs .picked {
		background: var(--surface-sunk);
		position: relative;
		z-index: 1;
		color: var(--text);
		font-weight: 650;
	}
	.tabs + label textarea {
		border-top-left-radius: 0;
	}
	textarea {
		display: block;
		width: 100%;
		font-family: var(--font-mono);
		font-size: 0.85rem;
	}
</style>
