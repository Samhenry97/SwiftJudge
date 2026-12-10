<script lang="ts">
	import { enhance } from '$app/forms';
	import OAuthButtons from '#lib/components/OAuthButtons.svelte';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	let busy = $state(false);
</script>

<svelte:head><title>Sign in · SwiftJudge</title></svelte:head>

<div class="wrap narrow">
	<h1>Sign in</h1>
	<div class="card">
		<OAuthButtons google={data.google} github={data.github} next={data.next} />

		{#if form?.message}
			<p class="error" role="alert">{form.message}</p>
		{/if}
		{#if form && 'unconfirmed' in form && form.unconfirmed}
			<form method="POST" action="/signup?/resend" class="resend">
				<input type="hidden" name="email" value={form.unconfirmed} />
				<button class="link-btn">Send the link again</button>
			</form>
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
			<input type="hidden" name="next" value={data.next} />
			<label class="field">
				<span>Username or email</span>
				<input name="login" autocomplete="username" required value={form?.login ?? ''} />
			</label>
			<label class="field">
				<span>Password</span>
				<input name="password" type="password" autocomplete="current-password" required />
			</label>
			<button class="btn primary wide" disabled={busy}>Sign in</button>
		</form>
		<p class="links">
			<a href="/reset">Forgot your password?</a>
			<a href="/signup">Create an account</a>
		</p>
	</div>
	<p class="dim small">
		Got a username and password for a contest? Sign in from that contest's own page, the address on
		your login card.
	</p>
</div>

<style>
	.links {
		display: flex;
		justify-content: space-between;
		margin: 1rem 0 0;
		font-size: 0.9rem;
	}
	.resend {
		margin: -0.5rem 0 1rem;
	}
	.small {
		font-size: 0.9rem;
		margin-top: 1.25rem;
	}
</style>
