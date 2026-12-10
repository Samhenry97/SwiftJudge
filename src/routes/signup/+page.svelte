<script lang="ts">
	import { enhance } from '$app/forms';
	import OAuthButtons from '#lib/components/OAuthButtons.svelte';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	let busy = $state(false);
	const values = $derived(form && 'email' in form ? form : null);
</script>

<svelte:head><title>Create an account · SwiftJudge</title></svelte:head>

<div class="wrap narrow">
	{#if form?.sent}
		<h1>Check your email</h1>
		<div class="card">
			{#if form.sendFailed}
				<p class="error" role="alert">We couldn't send the email. Try again below in a minute.</p>
			{:else}
				<p>
					We sent a link to <strong>{form.sent}</strong>. Open it to confirm your email, then sign
					in.
				</p>
			{/if}
			<form method="POST" action="?/resend" use:enhance>
				<input type="hidden" name="email" value={form.sent} />
				<button class="link-btn">Send the link again</button>
			</form>
		</div>
	{:else}
		<h1>Create an account</h1>
		<div class="card">
			<OAuthButtons google={data.google} github={data.github} />

			{#if form?.message}
				<p class="error" role="alert">{form.message}</p>
			{/if}

			<form
				method="POST"
				action="?/create"
				use:enhance={() => {
					busy = true;
					return async ({ update }) => {
						await update({ reset: false });
						busy = false;
					};
				}}
			>
				<label class="field">
					<span>Email</span>
					<input
						name="email"
						type="email"
						autocomplete="email"
						required
						value={values?.email ?? ''}
					/>
				</label>
				<label class="field">
					<span>Username</span>
					<input
						name="username"
						autocomplete="username"
						required
						minlength="2"
						maxlength="32"
						pattern="[a-zA-Z0-9.\-]+"
						value={values?.username ?? ''}
					/>
					<small>Letters, numbers, dots and dashes. Shown on scoreboards.</small>
				</label>
				<label class="field">
					<span>Password</span>
					<input
						name="password"
						type="password"
						autocomplete="new-password"
						required
						minlength="10"
					/>
					<small>At least 10 characters.</small>
				</label>
				<button class="btn primary wide" disabled={busy}>Create account</button>
			</form>
			<p class="links"><a href="/signin">Already have an account? Sign in</a></p>
		</div>
	{/if}
</div>

<style>
	.links {
		margin: 1rem 0 0;
		font-size: 0.9rem;
	}
</style>
