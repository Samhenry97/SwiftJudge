<script lang="ts">
	import '@fontsource-variable/bricolage-grotesque';
	import '@fontsource-variable/inter';
	import '@fontsource-variable/jetbrains-mono';
	import '#lib/styles/global.css';
	import Logo from '#lib/components/Logo.svelte';
	import ThemeToggle from '#lib/components/ThemeToggle.svelte';
	import UserMenu from '#lib/components/UserMenu.svelte';
	import { savedLocation } from '#lib/filters.ts';
	import { readSaved } from '#lib/remember.svelte.ts';
	import { beforeNavigate, goto } from '$app/navigation';
	import { page } from '$app/state';
	import type { LayoutProps } from './$types';

	let { data, children }: LayoutProps = $props();
	const v = $derived(data.viewer);
	// An in-app link to a list with saved filters goes straight to them, so the page loads once.
	// Links within the same page are the user changing or clearing filters, so they pass.
	beforeNavigate(({ type, from, to, cancel }) => {
		if ((type !== 'link' && type !== 'goto') || !to || to.url.origin !== location.origin) return;
		if (from?.url.pathname === to.url.pathname) return;
		const target = savedLocation(readSaved(), to.url);
		if (!target) return;
		cancel();
		goto(target);
	});

	// Inside a contest, the contest's own header takes over (src/routes/c/[slug]/(contest)).
	const contestMode = $derived(page.route.id?.startsWith('/c/[slug]/(contest)') ?? false);

	// Both headers (this one and the contest's) show a shadow once the page scrolls under them.
	let scrollY = $state(0);
	$effect(() => {
		document.documentElement.toggleAttribute('data-scrolled', scrollY > 0);
	});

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

<svelte:window bind:scrollY />

<a class="skip sr-only" href="#main">Skip to content</a>

{#if !contestMode}<header>
		<div class="wrap bar">
			<a class="brand" href={v?.kind === 'login' ? `/c/${v.contestSlug}` : '/'}>
				<Logo />
				<span>SwiftJudge</span>
			</a>
			<nav aria-label="Main">
				{#if v?.kind === 'login'}
					<a href="/c/{v.contestSlug}">{v.contestName}</a>
				{:else}
					<a
						href="/contests"
						aria-current={page.url.pathname.startsWith('/contests') ? 'page' : undefined}
					>
						Contests
					</a>
					<a
						href="/practice"
						aria-current={page.url.pathname.startsWith('/practice') ? 'page' : undefined}
					>
						Practice
					</a>
				{/if}
			</nav>
			<div class="end">
				{#if data.activeContest}
					<a class="back" href="/c/{data.activeContest.slug}">
						<span class="pulse" aria-hidden="true"></span>
						<span class="back-label">Back to</span>
						{data.activeContest.name}
					</a>
				{/if}
				<ThemeToggle />
				{#if v?.kind === 'account'}
					<UserMenu
						name={v.displayName}
						username={v.username}
						avatar={v.avatar}
						accountLink
						adminLink={v.isAdmin}
					/>
				{:else if v?.kind === 'login'}
					<UserMenu
						name={v.username}
						username={v.username}
						avatar={null}
						accountLink={false}
						detail={v.contestName}
					/>
				{:else if !onSignInPage}
					<a class="btn small primary sign-in" href="/signin">Sign in</a>
				{/if}
			</div>
		</div>
	</header>{/if}

<main id="main" class:contest={contestMode}>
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
	/* The header stays at the top, with a shadow once the page scrolls under it. */
	header {
		position: sticky;
		top: 0;
		z-index: 30;
		border-bottom: var(--outline);
		background: var(--surface);
		transition: box-shadow 150ms ease;
	}
	:global(:root[data-scrolled]) header {
		box-shadow: var(--header-shadow);
	}
	/* Problem pages need every row for the statement and editor, so the header scrolls away. */
	:global(:root:has(.solve-layout)) header {
		position: static;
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
	/* A running contest you're in, one click away from any site page. */
	.back {
		display: flex;
		align-items: center;
		gap: 0.4rem;
		max-width: 16rem;
		padding: 0.3rem 0.75rem;
		border: var(--outline);
		border-radius: 999px;
		background: color-mix(in srgb, var(--accent) 14%, var(--surface));
		color: var(--text);
		font-weight: 600;
		font-size: 0.9rem;
		text-decoration: none;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.back-label {
		color: var(--text-dim);
		font-weight: 500;
	}
	.pulse {
		flex: none;
		width: 0.5rem;
		height: 0.5rem;
		border-radius: 50%;
		background: var(--verdict-accepted);
		animation: pulse 2s ease-in-out infinite;
	}
	@keyframes pulse {
		50% {
			opacity: 0.35;
		}
	}
	@media (prefers-reduced-motion: reduce) {
		.pulse {
			animation: none;
		}
	}
	main {
		flex: 1;
		padding: 2rem 0 3rem;
	}
	main.contest {
		padding-top: 0;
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
		.brand span,
		.back-label {
			display: none;
		}
	}
</style>
