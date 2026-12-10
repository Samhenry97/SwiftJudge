<script lang="ts">
	import { enhance } from '$app/forms';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	let busy = $state(false);
</script>

<svelte:head><title>Sign in · {data.contest.name} · SwiftJudge</title></svelte:head>

<div class="wrap narrow">
	<p class="dim contest">{data.contest.name}</p>
	<h1>Sign in</h1>
	<div class="card">
		{#if data.contest.closed}
			<p>This contest is closed, so its logins no longer work.</p>
		{:else}
			{#if form?.message}
				<p class="error" role="alert">{form.message}</p>
			{/if}
			<form
				method="POST"
				use:enhance={() => {
					busy = true;
					return async ({ update }) => {
						await update({ reset: false });
						busy = false;
					};
				}}
			>
				<label class="field">
					<span>Username</span>
					<input
						name="username"
						autocomplete="username"
						autocapitalize="none"
						spellcheck="false"
						required
						value={form?.username ?? ''}
					/>
				</label>
				<label class="field">
					<span>Password</span>
					<input
						name="password"
						type="password"
						autocomplete="current-password"
						autocapitalize="none"
						spellcheck="false"
						required
					/>
					<small>Three words with dashes, as printed on your card.</small>
				</label>
				<button class="btn primary wide" disabled={busy}>Sign in</button>
			</form>
		{/if}
	</div>
	<p class="dim small">Have a SwiftJudge account? <a href="/signin">Sign in with it</a> instead.</p>
</div>

<style>
	.contest {
		margin-bottom: 0.25rem;
		font-weight: 600;
	}
	.small {
		font-size: 0.9rem;
		margin-top: 1.25rem;
	}
</style>
