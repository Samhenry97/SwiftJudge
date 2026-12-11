<script lang="ts">
	/**
	 * Where you write and send code: language, editor, upload, submit, and runs on samples or your
	 * own input (PLAN.md section 8). The page provides `?/submit` and `?/run` actions.
	 */
	import { enhance } from '$app/forms';
	import { onMount, type ComponentProps, type Snippet } from 'svelte';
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
		/** The problem's own limits, so a language's limits only show when they differ. */
		limits: { timeMs: number; memoryMb: number };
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

	const lang = $derived(languages.find((l) => l.id === language));
	const codeKey = (id: string) => `sj:code:${storageKey}:${id}`;

	onMount(() => {
		const saved = localStorage.getItem('sj:lang');
		language = languages.some((l) => l.id === saved) ? saved! : (languages[0]?.id ?? '');
		source = localStorage.getItem(codeKey(language)) ?? '';
		// Start with the first sample in the box, so Run works right away.
		if (!input) input = samples.find((s) => s.input !== null)?.input ?? '';
	});

	// Save as you type, so a reload or a switch of language doesn't lose work.
	$effect(() => {
		if (!language) return;
		const key = codeKey(language);
		const text = source;
		const t = setTimeout(() => {
			if (text) localStorage.setItem(key, text);
			else localStorage.removeItem(key);
		}, 400);
		return () => clearTimeout(t);
	});

	function switchLanguage(next: string) {
		if (source) localStorage.setItem(codeKey(language), source);
		language = next;
		localStorage.setItem('sj:lang', next);
		source = localStorage.getItem(codeKey(next)) ?? source;
	}

	async function upload(e: Event) {
		const el = e.currentTarget as HTMLInputElement;
		const file = el.files?.[0];
		el.value = '';
		uploadError = '';
		if (!file) return;
		if (file.size > 256 * 1024) {
			uploadError = 'That file is over 256 KB.';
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
		if (lang.timeLimitMs !== limits.timeMs) out.push(`${lang.timeLimitMs / 1000} s`);
		if (lang.memoryLimitMb !== limits.memoryMb) out.push(`${lang.memoryLimitMb} MB`);
		return out.length ? `${lang.name} gets ${out.join(' and ')}` : '';
	});

	const run = $derived(form?.run as ComponentProps<typeof RunResults>['run'] | undefined);
	const error = $derived((form?.error ?? '') as string);
	const runError = $derived((form?.runError ?? '') as string);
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
	{#if error}<p class="error" role="alert">{error}</p>{/if}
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
		{#if lang}<span class="dim small">
				{lang.version}
				{#if ownLimits}· {ownLimits}{/if}
				{#if lang.notes}· {lang.notes}{/if}
			</span>{/if}
		<label class="btn small upload">
			Upload a file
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

	<section class="try">
		<h2>Try it</h2>
		{#if samples.length}
			<div class="row samples">
				{#each samples as s, i (s.ord)}
					<button
						type="button"
						class="btn small"
						class:picked={s.input !== null && input === s.input}
						aria-pressed={s.input !== null && input === s.input}
						disabled={s.input === null}
						onclick={() => (input = s.input ?? '')}
					>
						Sample {i + 1}
					</button>
				{/each}
			</div>
		{/if}
		<label class="field">
			<span>Input</span>
			<textarea
				name="input"
				bind:value={input}
				rows="6"
				spellcheck="false"
				placeholder={samples.length
					? 'Pick a sample above or type your own input'
					: 'Type an input'}></textarea>
			{#if interactive}<small>For interactive problems this goes to the interactor.</small>{/if}
		</label>
		<div class="row actions">
			<button
				class="btn"
				formaction="?/run"
				name="which"
				value="input"
				disabled={!!busy || !source.trim()}
			>
				{busy === 'run' ? 'Running...' : 'Run'}
			</button>
			{#if samples.length}
				<button
					class="btn"
					formaction="?/run"
					name="which"
					value="all"
					disabled={!!busy || !source.trim()}
				>
					Run all samples
				</button>
			{/if}
			{#if busy && slow}<span class="dim" role="status">Starting a judge...</span>{/if}
		</div>
		{#if runError}<p class="error" role="alert">{runError}</p>{/if}
		{#if run}<RunResults {run} {interactive} />{/if}
	</section>

	<section class="send">
		<button class="btn primary big" disabled={!!busy || !source.trim()}>
			{busy === 'submit' ? 'Submitting...' : 'Submit'}
		</button>
		{@render result?.()}
	</section>
</form>

<style>
	.bar {
		gap: 0.75rem;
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
	.actions {
		gap: 0.5rem;
		align-items: center;
		margin-top: 0.75rem;
	}
	.samples {
		gap: 0.4rem;
		flex-wrap: wrap;
		margin-bottom: 0.75rem;
	}
	.solve {
		--editor-height: clamp(22rem, 58dvh, 46rem);
	}
	.try {
		margin-top: 1.25rem;
		padding-top: 0.25rem;
	}
	.try h2 {
		font-size: 1.15rem;
		margin-top: 0.5rem;
	}
	.send {
		margin-top: 1.5rem;
		padding-top: 1.25rem;
		border-top: var(--outline-w) dashed var(--line);
	}
	.picked {
		background: var(--accent-fill);
		color: var(--on-accent);
	}
	.big {
		width: 100%;
		padding: 0.7rem 1.6rem;
		font-size: 1.05rem;
	}
	textarea {
		font-family: var(--font-mono);
		font-size: 0.85rem;
	}
</style>
