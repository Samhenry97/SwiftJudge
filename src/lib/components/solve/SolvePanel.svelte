<script lang="ts">
	/**
	 * Where you write and send code: language, editor, upload, submit, and runs on samples or your
	 * own input (PLAN.md section 8). Run and Submit sit together under the editor. The input they
	 * run on folds away below. The page provides `?/submit` and `?/run` actions.
	 */
	import { enhance } from '$app/forms';
	import { onMount, untrack, type ComponentProps, type Snippet } from 'svelte';
	import { formatSize } from '#lib/format.ts';
	import CodeEditor from '../CodeEditor.svelte';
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
	let uploadError = $state('');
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
			uploadError = '';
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

	async function upload(e: Event) {
		const el = e.currentTarget as HTMLInputElement;
		const file = el.files?.[0];
		el.value = '';
		uploadError = '';
		if (!file) return;
		if (file.size > maxBytes) {
			uploadError = `That file is over ${formatSize(maxBytes)}.`;
			return;
		}
		const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
		const match = languages.find((l) => l.extensions.includes(ext));
		if (match && match.id !== language) switchLanguage(match.id);
		source = await file.text();
	}

	/** A language's own limits, when they differ from the problem's. */
	const ownLimits = $derived.by(() => {
		if (!lang) return '';
		const out = [];
		if (lang.timeLimitMs !== limits.timeMs) out.push(`${lang.timeLimitMs / 1000}s`);
		if (lang.memoryLimitMb !== limits.memoryMb) out.push(`${lang.memoryLimitMb} MB`);
		return out.length ? `${lang.name} gets ${out.join(' and ')}` : '';
	});
	const langInfo = $derived(lang ? [lang.version, lang.notes].filter(Boolean).join('. ') : '');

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
	<div class="row bar">
		<label class="lang">
			<span class="sr-only">Language</span>
			<select
				name="language"
				value={language}
				onchange={(e) => switchLanguage((e.currentTarget as HTMLSelectElement).value)}
			>
				{#each languages as l (l.id)}<option value={l.id}>{l.name}</option>{/each}
			</select>
		</label>
		{#if langInfo}
			<button type="button" class="info" aria-label={langInfo}>
				<svg viewBox="0 0 16 16" aria-hidden="true">
					<circle cx="8" cy="8" r="6.5" /><path d="M8 7.2v3.8M8 4.8v.1" />
				</svg>
				<span class="tip" aria-hidden="true">{langInfo}</span>
			</button>
		{/if}
		{#if ownLimits}<span class="dim small">{ownLimits}</span>{/if}
		<label class="btn small icon upload" title="Upload a file">
			<svg viewBox="0 0 16 16" aria-hidden="true">
				<path d="M8 10.5V2.5M4.5 6 8 2.5 11.5 6M2.5 10.5v2a1 1 0 0 0 1 1h9a1 1 0 0 0 1-1v-2" />
			</svg>
			<span class="sr-only">Upload a file</span>
			<input
				type="file"
				class="sr-only"
				accept={languages.flatMap((l) => l.extensions.map((x) => '.' + x)).join(',')}
				onchange={upload}
			/>
		</label>
	</div>
	{#if uploadError}<p class="error" role="alert">{uploadError}</p>{/if}
	<CodeEditor bind:value={source} mode={lang?.editorMode ?? ''} name="source" />
	<p class="size small" class:over={tooBig}>
		{#if unsaved}<span>Code this big isn't saved in your browser.</span>{/if}
		<span class="num">{formatSize(bytes)} of {formatSize(maxBytes)}</span>
	</p>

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
	.bar {
		gap: 0.6rem;
		align-items: center;
		flex-wrap: wrap;
		margin-bottom: 0.5rem;
	}
	.small {
		font-size: 0.85rem;
	}
	.upload {
		margin-left: auto;
		cursor: pointer;
	}
	.icon {
		display: inline-flex;
		align-items: center;
		padding: 0.35rem 0.5rem;
	}
	svg {
		width: 1rem;
		height: 1rem;
		fill: none;
		stroke: currentColor;
		stroke-width: 1.6;
		stroke-linecap: round;
		stroke-linejoin: round;
	}
	.info {
		position: relative;
		display: inline-flex;
		padding: 0.15rem;
		border: none;
		background: none;
		font: inherit;
		color: var(--text-dim);
		cursor: help;
		border-radius: 999px;
	}
	.info:focus-visible {
		outline: 2px solid var(--accent);
		outline-offset: 2px;
	}
	.tip {
		position: absolute;
		top: calc(100% + 0.4rem);
		left: -0.5rem;
		z-index: 20;
		width: max-content;
		max-width: 18rem;
		padding: 0.4rem 0.6rem;
		border: var(--outline-w) solid var(--line);
		border-radius: var(--radius);
		background: var(--surface);
		box-shadow: 0 4px 14px rgb(0 0 0 / 0.12);
		font-size: 0.85rem;
		line-height: 1.35;
		color: var(--text);
		opacity: 0;
		visibility: hidden;
		transition:
			opacity 120ms ease,
			visibility 0s linear 120ms;
		pointer-events: none;
	}
	.info:hover .tip,
	.info:focus-visible .tip {
		opacity: 1;
		visibility: visible;
		transition-delay: 150ms, 0s;
	}
	.size {
		display: flex;
		justify-content: flex-end;
		gap: 0.75rem;
		margin: 0.3rem 0 0;
		color: var(--text-dim);
	}
	.size.over {
		color: var(--danger);
	}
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
