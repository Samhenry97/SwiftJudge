<script lang="ts" module>
	export type SubmitLanguage = { id: string; name: string; extensions: string[] };
</script>

<script lang="ts">
	/**
	 * Picking a language and giving source code, by pasting or by choosing a file. Posts the fields
	 * `language` and `source`. Choosing a file fills the code box and picks the language from the
	 * file's extension. Used by the problem's Test tab.
	 */
	import type { Snippet } from 'svelte';
	import { formatSize } from '#lib/format.ts';

	let {
		languages,
		language = $bindable(''),
		source = $bindable(''),
		maxKb = 8192,
		children
	}: {
		languages: SubmitLanguage[];
		language?: string;
		source?: string;
		maxKb?: number;
		children?: Snippet;
	} = $props();

	let fileError = $state('');
	const bytes = $derived(new TextEncoder().encode(source).byteLength);

	async function pickFile(e: Event) {
		const input = e.currentTarget as HTMLInputElement;
		const file = input.files?.[0];
		input.value = '';
		fileError = '';
		if (!file) return;
		if (file.size > maxKb * 1024) {
			fileError = `That file is over ${formatSize(maxKb * 1024)}.`;
			return;
		}
		source = await file.text();
		const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
		const match = languages.find((l) => l.extensions.includes(ext));
		if (match) language = match.id;
	}
</script>

<div class="submit">
	<div class="top">
		<label class="field">
			<span>Language</span>
			<select name="language" bind:value={language} required>
				<option value="" disabled>Choose one</option>
				{#each languages as l (l.id)}<option value={l.id}>{l.name}</option>{/each}
			</select>
		</label>
		<label class="field">
			<span>Or choose a file</span>
			<input type="file" onchange={pickFile} />
		</label>
	</div>
	{#if fileError}<p class="error" role="alert">{fileError}</p>{/if}
	<label class="field">
		<span>Code</span>
		<textarea
			name="source"
			class="mono code"
			rows="14"
			spellcheck="false"
			autocomplete="off"
			bind:value={source}
			required></textarea>
		<small class:over={bytes > maxKb * 1024}>
			{formatSize(bytes)} of {formatSize(maxKb * 1024)}
		</small>
	</label>
	{@render children?.()}
</div>

<style>
	.top {
		display: flex;
		gap: 1rem;
		flex-wrap: wrap;
		align-items: end;
	}
	.top .field {
		flex: 1;
		min-width: 12rem;
	}
	.code {
		font-size: 0.85rem;
		tab-size: 4;
		white-space: pre;
		overflow-x: auto;
	}
	.over {
		color: var(--danger);
	}
</style>
