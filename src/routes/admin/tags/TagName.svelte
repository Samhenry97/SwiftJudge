<script lang="ts">
	/**
	 * A tag's name that saves itself a second after you stop typing, or straight away on Enter or
	 * when you leave the box. Without JavaScript, Enter posts the form.
	 */
	import { untrack } from 'svelte';
	import { deserialize } from '$app/forms';
	import { invalidateAll } from '$app/navigation';

	let { id, name }: { id: string; name: string } = $props();

	let value = $state(untrack(() => name));
	let saved = untrack(() => name);
	let status = $state<'' | 'saving' | 'saved' | 'error'>('');
	let error = $state('');
	let timer: ReturnType<typeof setTimeout> | undefined;
	let sending: Promise<void> | null = null;
	// Saving reorders the list, which would pull the box out from under you, so the page only
	// reloads once you leave it.
	let changed = false;

	async function save() {
		clearTimeout(timer);
		if (sending) await sending;
		const next = value.trim();
		if (next === saved) return;
		status = 'saving';
		sending = (async () => {
			const body = new FormData();
			body.set('id', id);
			body.set('name', next);
			try {
				const res = await fetch('?/rename', {
					method: 'POST',
					body,
					headers: { accept: 'application/json', 'x-sveltekit-action': 'true' }
				});
				const r = deserialize(await res.text());
				if (r.type === 'success') {
					saved = next;
					changed = true;
					status = 'saved';
				} else {
					error =
						r.type === 'failure'
							? String(r.data?.error ?? "That didn't save.")
							: "That didn't save.";
					status = 'error';
				}
			} catch {
				error = "That didn't save. Check your connection.";
				status = 'error';
			}
		})();
		await sending;
		sending = null;
	}

	function oninput() {
		status = '';
		clearTimeout(timer);
		timer = setTimeout(save, 1000);
	}

	async function onblur() {
		await save();
		if (changed && status === 'saved') {
			changed = false;
			await invalidateAll();
		}
	}
</script>

<form
	class="name"
	method="POST"
	action="?/rename"
	onsubmit={(e) => {
		e.preventDefault();
		save();
	}}
>
	<input type="hidden" name="id" value={id} />
	<input
		name="name"
		bind:value
		maxlength="40"
		aria-label="Name of {name}"
		aria-invalid={status === 'error'}
		aria-describedby="tag-status-{id}"
		{oninput}
		{onblur}
	/>
	<span id="tag-status-{id}" class="status {status}" aria-live="polite">
		{#if status === 'saving'}Saving{:else if status === 'saved'}Saved{:else if status === 'error'}{error}{/if}
	</span>
</form>

<style>
	.name {
		display: flex;
		align-items: center;
		gap: 0.75rem;
	}
	input {
		flex: 0 1 18rem;
		min-width: 0;
	}
	.status {
		font-size: 0.85rem;
		color: var(--text-dim);
	}
	.saved {
		color: var(--accent);
	}
	.error {
		color: var(--danger);
	}
</style>
