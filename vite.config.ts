import { defineConfig } from 'vitest/config';
import adapter from '@sveltejs/adapter-cloudflare';
import { sveltekit } from '@sveltejs/kit/vite';
import { DO_PORT, viteConfig } from './scripts/dev-config.js';

export default defineConfig({
	plugins: [
		sveltekit({
			compilerOptions: {
				// Force runes mode for the project, except for libraries. Can be removed in svelte 6.
				runes: ({ filename }) =>
					filename.split(/[/\\]/).includes('node_modules') ? undefined : true
			},
			// In dev, the Durable Object bindings point at the Worker scripts/dev.mjs runs.
			adapter: adapter({ platformProxy: { configPath: viteConfig() } })
		})
	],
	// personal-site's dev server uses 5173. OAuth callbacks in dev point at this port.
	// Live board sockets go to the Durable Object Worker, as `/live` does in production.
	server: {
		port: 5174,
		strictPort: true,
		proxy: { '/live': { target: `ws://localhost:${DO_PORT}`, ws: true } }
	},
	// Pre-bundling SvelteKit for SSR gives route code a second copy of it, and then thrown
	// redirect() and error() objects aren't recognised (adapter-cloudflare 8 with Kit 3.5).
	ssr: { optimizeDeps: { exclude: ['@sveltejs/kit'] } },
	preview: { port: 4174, strictPort: true },
	test: {
		expect: { requireAssertions: true },
		projects: [
			{
				extends: './vite.config.ts',
				test: {
					name: 'server',
					environment: 'node',
					include: ['src/**/*.{test,spec}.{js,ts}'],
					exclude: ['src/**/*.svelte.{test,spec}.{js,ts}']
				}
			}
		]
	}
});
