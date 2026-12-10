<script lang="ts">
	import { THEME_COOKIE } from '#lib/theme.ts';

	function current(): 'light' | 'dark' {
		const set = document.documentElement.dataset.theme;
		if (set === 'light' || set === 'dark') return set;
		return matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
	}

	function toggle() {
		const next = current() === 'dark' ? 'light' : 'dark';
		document.documentElement.dataset.theme = next;
		document.cookie = `${THEME_COOKIE}=${next}; path=/; max-age=31536000; samesite=lax`;
	}
</script>

<button class="toggle" type="button" onclick={toggle} aria-label="Switch light or dark mode">
	<svg class="moon" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
		<path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5Z" fill="currentColor" />
	</svg>
	<svg class="sun" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
		<circle cx="12" cy="12" r="4.5" fill="currentColor" />
		<g stroke="currentColor" stroke-width="2" stroke-linecap="round">
			<path
				d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"
			/>
		</g>
	</svg>
</button>

<style>
	.toggle {
		display: grid;
		place-items: center;
		width: 2.25rem;
		height: 2.25rem;
		padding: 0;
		color: var(--text);
		background: var(--surface);
		border: var(--outline);
		border-radius: var(--radius);
		box-shadow: var(--shadow);
		cursor: pointer;
	}
	.toggle:hover {
		background: var(--surface-2);
	}
	/* Show the mode you'd switch to. */
	.sun {
		display: none;
	}
	@media (prefers-color-scheme: dark) {
		:global(:root:not([data-theme='light'])) .sun {
			display: block;
		}
		:global(:root:not([data-theme='light'])) .moon {
			display: none;
		}
	}
	:global(:root[data-theme='dark']) .sun {
		display: block;
	}
	:global(:root[data-theme='dark']) .moon {
		display: none;
	}
</style>
