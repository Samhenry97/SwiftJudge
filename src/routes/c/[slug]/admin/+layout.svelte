<script lang="ts">
	import { page } from '$app/state';
	import type { LayoutProps } from './$types';

	let { data, children }: LayoutProps = $props();
	const base = $derived(`/c/${data.contest.slug}/admin`);
	const tabs = $derived([
		{ href: base, label: 'Overview' },
		{ href: `${base}/clock`, label: 'Clock' },
		{ href: `${base}/problems`, label: 'Problems' },
		{ href: `${base}/teams`, label: 'Teams' },
		{ href: `${base}/settings`, label: 'Settings' },
		{ href: `${base}/judges`, label: 'Judges' },
		{ href: `${base}/logins`, label: 'Logins' },
		{ href: `${base}/staff`, label: 'Staff' },
		{ href: `${base}/activity`, label: 'Activity' }
	]);
</script>

<div class="wrap">
	<p class="crumb"><a href="/c/{data.contest.slug}">{data.contest.name}</a></p>
	<nav class="tabs" aria-label="Contest admin">
		{#each tabs as t (t.href)}
			<a href={t.href} aria-current={page.url.pathname === t.href ? 'page' : undefined}>
				{t.label}
			</a>
		{/each}
	</nav>
	{@render children()}
</div>

<style>
	.crumb {
		margin-bottom: 0.5rem;
		font-weight: 600;
	}
	.tabs {
		margin-top: 0;
	}
</style>
