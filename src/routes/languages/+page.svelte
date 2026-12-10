<script lang="ts">
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const cmd = (argv: string[] | null) => (argv ?? []).join(' ');
</script>

<svelte:head>
	<title>Languages · SwiftJudge</title>
	<meta name="description" content="The compilers, versions and flags SwiftJudge judges with." />
</svelte:head>

<div class="wrap">
	<h1>Languages</h1>
	<p class="dim">
		Your code is saved under the file name shown, then compiled and run with these exact commands.
		Time and memory limits are multiplied by each language's factors. Time limits count CPU time.
	</p>
	<div class="list">
		{#each data.languages as l (l.id)}
			<section class="card">
				<h2>{l.name}</h2>
				<dl>
					<dt>Version</dt>
					<dd>{l.version || 'To be announced'}</dd>
					<dt>File</dt>
					<dd class="mono">{l.sourceName}</dd>
					{#if l.compileCmd}
						<dt>Compile</dt>
						<dd class="mono">{cmd(l.compileCmd)}</dd>
					{/if}
					<dt>Run</dt>
					<dd class="mono">{cmd(l.runCmd)}</dd>
					{#if l.timeFactor !== 1 || l.memoryFactor !== 1}
						<dt>Limits</dt>
						<dd>{l.timeFactor}× time, {l.memoryFactor}× memory</dd>
					{/if}
				</dl>
				{#if l.notes}<p>{l.notes}</p>{/if}
			</section>
		{/each}
	</div>
</div>

<style>
	.list {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(20rem, 1fr));
		gap: 1rem;
	}
	h2 {
		margin-top: 0;
	}
	dl {
		display: grid;
		grid-template-columns: auto 1fr;
		gap: 0.3rem 1rem;
		margin: 0;
	}
	dt {
		font-weight: 600;
	}
	dd {
		margin: 0;
		overflow-wrap: anywhere;
	}
	.mono {
		font-size: 0.85rem;
	}
</style>
