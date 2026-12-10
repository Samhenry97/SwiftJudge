<script lang="ts">
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
</script>

<svelte:head><title>Confirm your email · SwiftJudge</title></svelte:head>

<div class="wrap narrow">
	<h1>Confirm your email</h1>
	<div class="card">
		{#if form?.message}
			<p class="error" role="alert">{form.message}</p>
		{/if}
		{#if data.valid}
			<p>Confirm <strong>{data.email}</strong> for your SwiftJudge account.</p>
			<form method="POST">
				<button class="btn primary wide">Confirm email</button>
			</form>
		{:else}
			<p>This link has expired or was already used.</p>
			<p>Sign in to get a new one, or reset your password.</p>
			<div class="row">
				<a class="btn" href="/signin">Sign in</a>
				<a class="btn" href="/reset">Reset password</a>
			</div>
		{/if}
	</div>
</div>
