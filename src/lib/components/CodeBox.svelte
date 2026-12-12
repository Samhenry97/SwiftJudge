<script lang="ts" module>
	export type CodeBoxLanguage = {
		id: string;
		name: string;
		extensions: string[];
		editorMode?: string;
		version?: string;
		notes?: string;
	};
</script>

<script lang="ts">
	/**
	 * The language bar, upload button and code editor, with the file size under it. Posts the
	 * fields `language` and `source`. Problem pages and the Test tab both use it.
	 */
	import { formatSize } from '#lib/format.ts';
	import CodeEditor from './CodeEditor.svelte';

	type Props = {
		languages: CodeBoxLanguage[];
		language?: string;
		source?: string;
		maxBytes: number;
		/** Runs when you pick a language or upload a file in another one. Sets `language` if unset. */
		onpick?: (id: string) => void;
		/** Shown dim after the language, like a language's own limits. */
		note?: string;
		/** Shown before the file size. */
		warning?: string;
	};
	let {
		languages,
		language = $bindable(''),
		source = $bindable(''),
		maxBytes,
		onpick,
		note = '',
		warning = ''
	}: Props = $props();

	let uploadError = $state('');
	const lang = $derived(languages.find((l) => l.id === language));
	const bytes = $derived(new TextEncoder().encode(source).byteLength);
	const info = $derived(lang ? [lang.version, lang.notes].filter(Boolean).join('. ') : '');

	function pick(id: string) {
		if (onpick) onpick(id);
		else language = id;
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
		if (match && match.id !== language) pick(match.id);
		source = await file.text();
	}
</script>

<div class="row bar">
	<label class="lang">
		<span class="sr-only">Language</span>
		<select
			name="language"
			value={language}
			onchange={(e) => pick((e.currentTarget as HTMLSelectElement).value)}
		>
			{#each languages as l (l.id)}<option value={l.id}>{l.name}</option>{/each}
		</select>
	</label>
	{#if info}
		<button type="button" class="info" aria-label={info}>
			<svg viewBox="0 0 16 16" aria-hidden="true">
				<circle cx="8" cy="8" r="6.5" /><path d="M8 7.2v3.8M8 4.8v.1" />
			</svg>
			<span class="tip" aria-hidden="true">{info}</span>
		</button>
	{/if}
	{#if note}<span class="dim small">{note}</span>{/if}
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
<p class="size small" class:over={bytes > maxBytes}>
	{#if warning}<span>{warning}</span>{/if}
	<span class="num">{formatSize(bytes)} of {formatSize(maxBytes)}</span>
</p>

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
</style>
