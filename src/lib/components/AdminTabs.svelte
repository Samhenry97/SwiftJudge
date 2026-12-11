<script lang="ts">
	import { page } from '$app/state';

	/*
	 * The site admin tabs. Problems lives at /problems because contest staff use it too, so
	 * that page shows these tabs itself when a site admin opens it.
	 */
	const tabs = [
		{ href: '/admin', label: 'Contests' },
		{ href: '/admin/accounts', label: 'Accounts' },
		{ href: '/problems', label: 'Problems' },
		{ href: '/admin/languages', label: 'Languages' },
		{ href: '/admin/tags', label: 'Tags' },
		{ href: '/admin/judges', label: 'Judges' },
		{ href: '/admin/activity', label: 'Activity' }
	];
</script>

<h1>Admin</h1>
<nav class="tabs" aria-label="Admin">
	{#each tabs as t (t.href)}
		<a href={t.href} aria-current={page.url.pathname === t.href ? 'page' : undefined}>
			{t.label}
		</a>
	{/each}
</nav>
