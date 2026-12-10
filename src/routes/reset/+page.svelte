<script lang="ts">
	import { enhance } from '$app/forms';
	import type { PageProps } from './$types';

	let { form }: PageProps = $props();
</script>

<svelte:head><title>Reset your password · SwiftJudge</title></svelte:head>

<div class="wrap narrow">
	<h1>Reset your password</h1>
	<div class="card">
		{#if form?.sent}
			<p>
				If an account uses <strong>{form.sent}</strong>, we sent it a link to choose a new password.
				The link works for one hour.
			</p>
		{:else}
			{#if form?.message}
				<p class="error" role="alert">{form.message}</p>
			{/if}
			<form method="POST" use:enhance>
				<label class="field">
					<span>Email</span>
					<input
						name="email"
						type="email"
						autocomplete="email"
						required
						value={form?.email ?? ''}
					/>
				</label>
				<button class="btn primary wide">Send reset link</button>
			</form>
		{/if}
	</div>
	<p class="dim small">
		Contest logins can't reset their own passwords. Ask your contest admin for a new one.
	</p>
</div>

<style>
	.small {
		font-size: 0.9rem;
		margin-top: 1.25rem;
	}
</style>
