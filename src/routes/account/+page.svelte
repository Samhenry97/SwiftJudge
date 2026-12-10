<script lang="ts">
	import { enhance } from '$app/forms';
	import Avatar from '#lib/components/Avatar.svelte';
	import { deviceName, formatTime } from '#lib/format.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	const a = $derived(data.account);
	const providers = [
		{ id: 'google', name: 'Google' },
		{ id: 'github', name: 'GitHub' }
	] as const;
	const PROVIDER_NAMES = { google: 'Google', github: 'GitHub' };

	let busy = $state(false);

	/** Crop to a centred square and shrink it before upload. This also drops photo metadata. */
	async function square(file: File, size = 256): Promise<File> {
		const img = await createImageBitmap(file);
		const side = Math.min(img.width, img.height);
		const canvas = document.createElement('canvas');
		canvas.width = canvas.height = Math.min(size, side);
		canvas
			.getContext('2d')!
			.drawImage(
				img,
				(img.width - side) / 2,
				(img.height - side) / 2,
				side,
				side,
				0,
				0,
				canvas.width,
				canvas.height
			);
		img.close();
		const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/webp', 0.9));
		if (!blob) return file;
		// Safari can't encode WebP and hands back a PNG instead.
		const ext = blob.type === 'image/webp' ? 'webp' : 'png';
		return new File([blob], `picture.${ext}`, { type: blob.type });
	}

	async function pickPicture(e: Event) {
		const input = e.currentTarget as HTMLInputElement;
		const file = input.files?.[0];
		if (!file) return;
		let ready = file;
		try {
			ready = await square(file);
		} catch {
			// The browser couldn't read it. Send it as is and let the server say what's wrong.
		}
		const list = new DataTransfer();
		list.items.add(ready);
		input.files = list.files;
		input.form?.requestSubmit();
	}
</script>

<svelte:head><title>Your account · SwiftJudge</title></svelte:head>

<div class="wrap">
	<div class="head">
		<Avatar src={a.avatar} size={88} />
		<div>
			<h1>{a.displayName}</h1>
			<p class="dim">@{a.username}</p>
			<div class="pic">
				<form
					method="POST"
					action="?/pictureUpload"
					enctype="multipart/form-data"
					use:enhance={() => {
						busy = true;
						return async ({ update }) => {
							await update();
							busy = false;
						};
					}}
				>
					<label class="btn small" class:disabled={busy}>
						{busy ? 'Uploading' : a.avatar ? 'Change picture' : 'Upload picture'}
						<input
							class="sr-only"
							type="file"
							name="picture"
							accept="image/png,image/jpeg,image/gif,image/webp"
							disabled={busy}
							onchange={pickPicture}
						/>
					</label>
					<noscript><button class="btn small">Upload</button></noscript>
				</form>
				{#each data.picture.providers as p (p)}
					{#if data.picture.source !== p}
						<form method="POST" action="?/pictureUse" use:enhance>
							<input type="hidden" name="provider" value={p} />
							<button class="btn small">Use {PROVIDER_NAMES[p]} picture</button>
						</form>
					{/if}
				{/each}
				{#if a.avatar}
					<form method="POST" action="?/pictureRemove" use:enhance>
						<button class="btn small">Remove</button>
					</form>
				{/if}
			</div>
			{#if form && 'picture' in form}<p class="error" role="alert">{form.picture}</p>{/if}
		</div>
	</div>

	<div class="grid">
		<section class="card">
			<h2>Profile</h2>
			{#if form?.profile}<p class="error" role="alert">{form.profile}</p>{/if}
			{#if form?.profileSaved}<p class="notice" role="status">Saved.</p>{/if}
			<form
				method="POST"
				action="?/profile"
				use:enhance={() =>
					({ update }) =>
						update({ reset: false })}
			>
				<label class="field">
					<span>Name</span>
					<input name="displayName" required maxlength="80" value={a.displayName} />
				</label>
				<label class="field">
					<span>Username</span>
					<input name="username" required minlength="2" maxlength="32" value={a.username} />
				</label>
				<div class="field">
					<span>Email</span>
					<div>
						{a.email ?? 'None'}
						{#if a.email && !a.emailVerified}<span class="tag dim">Not confirmed</span>{/if}
					</div>
				</div>
				<button class="btn primary">Save</button>
			</form>
		</section>

		<section class="card">
			<h2>Password</h2>
			{#if form?.password}<p class="error" role="alert">{form.password}</p>{/if}
			{#if form?.passwordSaved}
				<p class="notice" role="status">Password saved. Every other device was signed out.</p>
			{/if}
			{#if !a.email || !a.emailVerified}
				<p class="dim">You need a confirmed email to use a password.</p>
			{:else}
				<form method="POST" action="?/password" use:enhance>
					<input type="hidden" name="username" value={a.username} autocomplete="username" />
					{#if a.hasPassword}
						<label class="field">
							<span>Current password</span>
							<input name="current" type="password" autocomplete="current-password" required />
						</label>
					{/if}
					<label class="field">
						<span>{a.hasPassword ? 'New password' : 'Password'}</span>
						<input
							name="password"
							type="password"
							autocomplete="new-password"
							required
							minlength="10"
						/>
						<small>At least 10 characters.</small>
					</label>
					<button class="btn primary">{a.hasPassword ? 'Change password' : 'Set password'}</button>
				</form>
			{/if}
		</section>

		<section class="card">
			<h2>Sign-in methods</h2>
			{#if form?.linkError}<p class="error" role="alert">{form.linkError}</p>{/if}
			{#if form?.unlinked}<p class="notice" role="status">{form.unlinked} is unlinked.</p>{/if}
			<ul class="list">
				{#each providers as p (p.id)}
					<li>
						<span>{p.name}</span>
						{#if data.linked.includes(p.id)}
							<form method="POST" action="?/unlink" use:enhance>
								<input type="hidden" name="provider" value={p.id} />
								<button class="btn small">Unlink</button>
							</form>
						{:else if data.providers[p.id]}
							<a class="btn small" href="/auth/{p.id}?next=/account" data-sveltekit-reload>Link</a>
						{:else}
							<span class="dim">Not available yet</span>
						{/if}
					</li>
				{/each}
				<li>
					<span>Password</span>
					<span class="dim">{a.hasPassword ? 'Set' : 'Not set'}</span>
				</li>
			</ul>
		</section>

		<section class="card">
			<h2>Where you're signed in</h2>
			<ul class="list">
				{#each data.sessions as s (s.id)}
					<li>
						<span>
							{deviceName(s.userAgent)}
							<small class="dim">
								{s.current ? 'This device' : `Last used ${formatTime(s.lastSeenAt)}`}
							</small>
						</span>
						{#if !s.current}
							<form method="POST" action="?/endSession" use:enhance>
								<input type="hidden" name="id" value={s.id} />
								<button class="btn small">Sign out</button>
							</form>
						{/if}
					</li>
				{/each}
			</ul>
			{#if data.sessions.length > 1}
				<form method="POST" action="?/endOthers" use:enhance>
					<button class="btn">Sign out everywhere else</button>
				</form>
			{/if}
		</section>
	</div>
</div>

<style>
	.head {
		display: flex;
		align-items: center;
		gap: 1.1rem;
		margin-bottom: 1.75rem;
	}
	.head h1 {
		margin: 0;
	}
	.head p {
		margin: 0.15rem 0 0;
	}
	.pic {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
		margin-top: 0.7rem;
	}
	.pic label {
		cursor: pointer;
	}
	.pic label:focus-within {
		outline: 2px solid var(--focus);
		outline-offset: 2px;
	}
	.pic .disabled {
		opacity: 0.6;
		pointer-events: none;
	}
	.head .error {
		margin: 0.6rem 0 0;
	}
	.grid {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(20rem, 1fr));
		gap: 1.25rem;
		align-items: start;
	}
	.grid h2 {
		margin-top: 0;
	}
	.list {
		list-style: none;
		padding: 0;
		margin: 0 0 1rem;
	}
	.list li {
		display: flex;
		justify-content: space-between;
		align-items: center;
		gap: 1rem;
		padding: 0.55rem 0;
		border-bottom: 1px solid var(--line);
	}
	.list li:last-child {
		border-bottom: 0;
	}
	.list small {
		display: block;
	}
</style>
