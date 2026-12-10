<script lang="ts">
	import { enhance } from '$app/forms';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
</script>

<svelte:head><title>Choose a new password · SwiftJudge</title></svelte:head>

<div class="wrap narrow">
	<h1>Choose a new password</h1>
	<div class="card">
		{#if data.valid}
			{#if form?.message}
				<p class="error" role="alert">{form.message}</p>
			{/if}
			<form method="POST" use:enhance>
				<label class="field">
					<span>New password</span>
					<input
						name="password"
						type="password"
						autocomplete="new-password"
						required
						minlength="10"
					/>
					<small>At least 10 characters. This signs you out on every other device.</small>
				</label>
				<button class="btn primary wide">Save password</button>
			</form>
		{:else}
			<p>This link has expired or was already used.</p>
			<a class="btn" href="/reset">Get a new link</a>
		{/if}
	</div>
</div>
