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
		{ href: `${base}/problemset`, label: 'Problemset' },
		{ href: `${base}/exports`, label: 'Exports' },
		{ href: `${base}/staff`, label: 'Staff' },
		{ href: `${base}/activity`, label: 'Activity' }
	]);
	// The first tab is the area's home, so it only lights up there. The rest cover their subpages.
	const current = (href: string) =>
		href === base
			? page.url.pathname === base
			: page.url.pathname === href || page.url.pathname.startsWith(`${href}/`);
</script>

<nav class="subtabs" aria-label="Contest admin">
	{#each tabs as t (t.href)}
		<a href={t.href} aria-current={current(t.href) ? 'page' : undefined}>{t.label}</a>
	{/each}
</nav>
{@render children()}
