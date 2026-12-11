<script lang="ts">
	/**
	 * A code editor with syntax highlighting. It starts as a plain textarea, so it works before
	 * CodeMirror loads, and the textarea carries `name` for forms either way.
	 */
	import { onMount } from 'svelte';
	import type { Editor } from '#lib/editor/setup.ts';

	type Props = { value: string; mode: string; name?: string; label?: string };
	let { value = $bindable(''), mode, name, label = 'Source code' }: Props = $props();

	let host: HTMLDivElement | undefined = $state();
	let editor: Editor | undefined = $state();

	onMount(() => {
		let gone = false;
		import('#lib/editor/setup.ts').then(({ createEditor }) => {
			if (gone || !host) return;
			editor = createEditor(host, {
				doc: value,
				mode,
				label,
				onChange: (doc) => (value = doc)
			});
		});
		return () => {
			gone = true;
			editor?.destroy();
		};
	});

	$effect(() => editor?.setMode(mode));
	$effect(() => editor?.setDoc(value));
</script>

<div class="editor" class:ready={!!editor}>
	<div class="host" bind:this={host}></div>
	<textarea
		{name}
		bind:value
		aria-label={label}
		spellcheck="false"
		autocomplete="off"
		hidden={!!editor}></textarea>
</div>

<style>
	.editor {
		border: var(--outline);
		border-radius: var(--radius);
		overflow: hidden;
		height: var(--editor-height, 26rem);
		resize: vertical;
		background: var(--surface);
	}
	.host {
		height: 100%;
	}
	.editor:not(.ready) .host {
		display: none;
	}
	textarea {
		width: 100%;
		height: 100%;
		border: 0;
		padding: 0.5rem;
		font-family: var(--font-mono);
		font-size: 0.85rem;
		background: var(--surface);
		color: var(--text);
		resize: none;
	}
	.editor:focus-within {
		outline: 2px solid var(--focus);
		outline-offset: 2px;
	}
</style>
