<script lang="ts">
	import { afterNavigate } from '$app/navigation';
	import Avatar from './Avatar.svelte';

	type Props = {
		name: string;
		username: string;
		avatar: string | null;
		/** Site accounts get an account link. Contest logins only get sign out. */
		accountLink: boolean;
		/** Site admins get a link to the admin pages here, so the header looks the same for everyone. */
		adminLink?: boolean;
		/** A second line under the name, like the contest a login belongs to. */
		detail?: string;
	};
	let { name, username, avatar, accountLink, adminLink = false, detail }: Props = $props();

	let open = $state(false);
	let root: HTMLDivElement;
	let button: HTMLButtonElement;

	afterNavigate(() => (open = false));

	function onWindowClick(e: MouseEvent) {
		if (open && !root.contains(e.target as Node)) open = false;
	}

	function onKeydown(e: KeyboardEvent) {
		if (open && e.key === 'Escape') {
			open = false;
			button.focus();
		}
	}
</script>

<svelte:window onclick={onWindowClick} onkeydown={onKeydown} />

<div class="menu" bind:this={root}>
	<button
		bind:this={button}
		class="trigger"
		type="button"
		aria-expanded={open}
		aria-controls="user-menu"
		aria-label="Account menu for {username}"
		onclick={() => (open = !open)}
	>
		<Avatar src={avatar} size={32} />
	</button>
	{#if open}
		<div class="panel" id="user-menu">
			<div class="who">
				<Avatar src={avatar} size={40} />
				<div>
					<strong>{name}</strong>
					<span>{detail ?? `@${username}`}</span>
				</div>
			</div>
			{#if accountLink}
				<a href="/account">Your account</a>
			{/if}
			{#if adminLink}
				<a href="/admin">Admin</a>
			{/if}
			<form method="POST" action="/signout">
				<button>Sign out</button>
			</form>
		</div>
	{/if}
</div>

<style>
	.menu {
		position: relative;
	}
	.trigger {
		display: block;
		padding: 0;
		border: 0;
		border-radius: 50%;
		background: none;
		cursor: pointer;
	}
	.trigger:hover :global(.avatar),
	.trigger[aria-expanded='true'] :global(.avatar) {
		box-shadow: 0 0 0 2px var(--accent);
	}
	.panel {
		position: absolute;
		top: calc(100% + 0.5rem);
		right: 0;
		z-index: 20;
		min-width: 15rem;
		padding: 0.35rem;
		background: var(--surface);
		border: var(--outline);
		border-radius: var(--radius);
		box-shadow: var(--shadow);
	}
	.who {
		display: flex;
		align-items: center;
		gap: 0.7rem;
		padding: 0.5rem 0.6rem 0.7rem;
		margin-bottom: 0.3rem;
		border-bottom: 1px solid var(--line);
	}
	.who div {
		display: grid;
		min-width: 0;
	}
	.who strong,
	.who span {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.who span {
		color: var(--text-dim);
		font-size: 0.85rem;
	}
	.panel a,
	.panel form button {
		display: block;
		width: 100%;
		padding: 0.5rem 0.6rem;
		border: 0;
		border-radius: calc(var(--radius) - 3px);
		background: none;
		color: var(--text);
		font: inherit;
		font-weight: 600;
		text-align: left;
		text-decoration: none;
		cursor: pointer;
	}
	.panel a:hover,
	.panel form button:hover {
		background: var(--surface-2);
	}
</style>
