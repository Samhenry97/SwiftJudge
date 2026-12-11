<script lang="ts">
	import { enhance } from '$app/forms';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	const closed = $derived(data.contest.state === 'closed');
	const copy = $derived(form && 'copyError' in form ? form : null);
</script>

<svelte:head><title>Manage · {data.contest.name} · SwiftJudge</title></svelte:head>

<h1>{data.contest.name}</h1>

<dl class="facts">
	<dt>Kind</dt>
	<dd>{data.contest.visibility === 'open' ? 'Open' : 'Private'}</dd>
	<dt>Address</dt>
	<dd class="mono">swiftjudge.com/c/{data.contest.slug}</dd>
	{#if data.contest.visibility === 'private'}
		<dt>Login page</dt>
		<dd class="mono">swiftjudge.com/c/{data.contest.slug}/login</dd>
	{/if}
	<dt>Active logins</dt>
	<dd class="num">{data.logins}</dd>
	<dt>Staff with site accounts</dt>
	<dd class="num">{data.staff}</dd>
</dl>

{#if data.canCopy}
	<section class="card copy">
		<h2>Copy this contest</h2>
		<p>
			The copy gets the settings, length, freeze, divisions and problems, with the same versions.
			Teams, logins, staff, submissions and clarifications stay here. Set its start on the Clock
			page, or leave an open copy without one to keep it running for good.
		</p>
		{#if copy?.copyError}<p class="error" role="alert">{copy.copyError}</p>{/if}
		<form method="POST" action="?/duplicate" use:enhance>
			<div class="cols">
				<label class="field">
					<span>Name</span>
					<input
						name="name"
						required
						maxlength="120"
						value={copy && 'name' in copy ? copy.name : ''}
					/>
				</label>
				<label class="field">
					<span>Address</span>
					<input
						name="slug"
						maxlength="48"
						placeholder="Made from the name"
						value={copy && 'slug' in copy ? copy.slug : ''}
					/>
					<small>swiftjudge.com/c/your-address</small>
				</label>
				<label class="field">
					<span>Kind</span>
					<select
						name="visibility"
						value={copy && 'visibility' in copy
							? copy.visibility
							: data.canCopyOpen
								? 'open'
								: 'private'}
					>
						<option value="open" disabled={!data.canCopyOpen}>
							Open: listed, anyone with an account can join
						</option>
						<option value="private">Private: teams get logins from you</option>
					</select>
					{#if !data.canCopyOpen}
						<small>Open copies wait until this contest ends, so its problems don't leak.</small>
					{/if}
				</label>
			</div>
			<button class="btn">Copy contest</button>
		</form>
	</section>
{/if}

<section class="card state">
	<h2>{closed ? 'This contest is closed' : 'Close the contest'}</h2>
	{#if form && 'message' in form}<p class="error" role="alert">{form.message}</p>{/if}
	{#if closed}
		<p>Its contest logins don't work. Results and history are kept.</p>
	{:else}
		<p>
			Closing signs out every contest login and stops them working. Results and history are kept,
			and you can reopen it.
		</p>
	{/if}
	{#if data.canClose}
		<form
			method="POST"
			action="?/setState"
			use:enhance={({ cancel }) => {
				if (!closed && !confirm('Close this contest? Every contest login is signed out.')) cancel();
			}}
		>
			<input type="hidden" name="close" value={closed ? 'false' : 'true'} />
			<button class="btn {closed ? '' : 'danger'}">
				{closed ? 'Reopen contest' : 'Close contest'}
			</button>
		</form>
	{:else}
		<p class="dim">Only staff signed in with a site account can close the contest.</p>
	{/if}
</section>

<style>
	.facts {
		display: grid;
		grid-template-columns: max-content 1fr;
		gap: 0.4rem 1.5rem;
		margin: 0 0 2rem;
	}
	.facts dt {
		color: var(--text-dim);
	}
	.facts dd {
		margin: 0;
	}
	.state h2,
	.copy h2 {
		margin-top: 0;
	}
	.copy {
		margin-bottom: 1.5rem;
	}
	.cols {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(14rem, 1fr));
		gap: 0 1rem;
	}
</style>
