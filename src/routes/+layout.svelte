<script lang="ts">
	import '@fontsource-variable/bricolage-grotesque';
	import '@fontsource-variable/inter';
	import '@fontsource-variable/jetbrains-mono';
	import '#lib/styles/global.css';
	import Logo from '#lib/components/Logo.svelte';
	import ThemeToggle from '#lib/components/ThemeToggle.svelte';
	import UserMenu from '#lib/components/UserMenu.svelte';
	import { page } from '$app/state';
	import type { LayoutProps } from './$types';

	let { data, children }: LayoutProps = $props();
	const v = $derived(data.viewer);
	const onSignInPage = $derived(
		page.url.pathname === '/signin' || /^\/c\/[^/]+\/login$/.test(page.url.pathname)
	);
</script>

<svelte:head>
	<title>SwiftJudge</title>
	<meta
		name="description"
		content="Run programming contests with automatic judging and a live scoreboard."
	/>
</svelte:head>

<a class="skip sr-only" href="#main">Skip to content</a>

<header>
	<div class="wrap bar">
		<a class="brand" href={v?.kind === 'login' ? `/c/${v.contestSlug}` : '/'}>
			<Logo />
			<span>SwiftJudge</span>
		</a>
		<nav aria-label="Main">
			{#if v?.kind === 'login'}
				<a href="/c/{v.contestSlug}">{v.contestName}</a>
			{:else}
				<a href="/" aria-current={page.url.pathname === '/' ? 'page' : undefined}>Contests</a>
				<a
					href="/practice"
					aria-current={page.url.pathname.startsWith('/practice') ? 'page' : undefined}
				>
					Practice
				</a>
				{#if v?.kind === 'account' && v.isAdmin}
					<a
						href="/admin"
						aria-current={page.url.pathname.startsWith('/admin') ? 'page' : undefined}
					>
						Admin
					</a>
				{/if}
			{/if}
		</nav>
		<div class="end">
			<ThemeToggle />
			{#if v?.kind === 'account'}
				<UserMenu name={v.displayName} username={v.username} avatar={v.avatar} accountLink />
			{:else if v?.kind === 'login'}
				<UserMenu
					name={v.username}
					username={v.username}
					avatar={null}
					accountLink={false}
					detail={v.contestName}
				/>
			{:else if !onSignInPage}
				<a class="btn small primary" href="/signin">Sign in</a>
			{/if}
		</div>
	</div>
</header>

<main id="main">
	{#if data.flash}
		<div class="wrap">
			<p class={data.flash.kind} role="status">{data.flash.text}</p>
		</div>
	{/if}
	{@render children()}
</main>

<footer>
	<div class="wrap foot">
		<span>SwiftJudge</span>
		<a href="/languages">Languages</a>
		<a href="/privacy">Privacy</a>
		<a href="/terms">Terms</a>
	</div>
</footer>

<style>
	.skip:focus {
		position: fixed;
		top: 0.5rem;
		left: 0.5rem;
		width: auto;
		height: auto;
		clip: auto;
		padding: 0.5rem 0.75rem;
		background: var(--surface);
		border: var(--outline);
		z-index: 10;
	}
	header {
		border-bottom: var(--outline);
		background: var(--surface);
	}
	.bar {
		display: flex;
		align-items: center;
		gap: 1.5rem;
		min-height: 3.75rem;
	}
	.brand {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		font-family: var(--font-display);
		font-weight: 800;
		font-size: 1.2rem;
		color: var(--text);
		text-decoration: none;
	}
	.brand :global(svg) {
		color: var(--accent);
	}
	nav {
		display: flex;
		gap: 1.1rem;
		flex: 1;
	}
	nav a {
		color: var(--text-dim);
		text-decoration: none;
		font-weight: 600;
	}
	nav a:hover,
	nav a[aria-current='page'] {
		color: var(--text);
	}
	.end {
		display: flex;
		align-items: center;
		gap: 0.75rem;
	}
	main {
		flex: 1;
		padding: 2rem 0 3rem;
	}
	footer {
		border-top: 1px solid var(--line);
		padding: 1rem 0;
		color: var(--text-dim);
		font-size: 0.85rem;
	}
	.foot {
		display: flex;
		gap: 1rem;
	}
	.foot a {
		color: inherit;
	}
	@media (max-width: 40rem) {
		.bar {
			flex-wrap: wrap;
			gap: 0.5rem 1rem;
			padding-top: 0.5rem;
			padding-bottom: 0.5rem;
		}
		.brand span {
			display: none;
		}
	}
</style>
