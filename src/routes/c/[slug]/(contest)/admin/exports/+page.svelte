<script lang="ts">
	import { enhance } from '$app/forms';
	import { formatTime } from '#lib/format.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	let saving = $state(false);
	const size = (b: number) =>
		b < 1024 * 1024
			? `${Math.max(1, Math.round(b / 1024))} KB`
			: `${(b / 1024 / 1024).toFixed(1)} MB`;
</script>

<svelte:head><title>Exports · {data.contest.name}</title></svelte:head>

{#if form?.error}<p class="error" role="alert">{form.error}</p>{/if}
{#if form?.done}<p class="notice" role="status">{form.done}</p>{/if}

<section class="card">
	<h2>Standings</h2>
	<p class="dim">
		The real results, with nothing hidden by the freeze.{#if !data.over}
			The contest isn't over, so these are the standings so far.{/if} Unofficial teams are marked and
		placed after the official ones.
	</p>
	<form method="GET" class="row opts">
		{#if data.divisions.length}
			<label class="row">
				<span>Division</span>
				<select name="division">
					<option value="">Everyone</option>
					{#each data.divisions as d (d.id)}<option value={d.id}>{d.name}</option>{/each}
				</select>
			</label>
		{/if}
		<label class="check">
			<input type="checkbox" name="masked" value="1" checked={data.maskNames} />
			Aliases instead of names
		</label>
		<div class="row buttons">
			<button class="btn primary" formaction="exports/standings.csv">Download CSV</button>
			<button class="btn" formaction="exports/standings">Print standings</button>
			<button class="btn" formaction="exports/teams">Print results for coaches</button>
		</div>
	</form>
	<p class="dim small">Results for coaches always use real names: one page per team.</p>
</section>

<section class="card">
	<h2>Contest archive</h2>
	<p class="dim">
		One zip with the settings, problems, teams, every submission and its source, test results, the
		verdict audit log, clarifications and standings. It's kept until you delete the contest.
	</p>
	<form
		method="POST"
		action="?/archive"
		use:enhance={() => {
			saving = true;
			return async ({ update }) => {
				await update();
				saving = false;
			};
		}}
	>
		<button class="btn primary" disabled={saving}>{saving ? 'Saving…' : 'Save an archive'}</button>
	</form>
	{#if data.archives.length}
		<ul class="archives">
			{#each data.archives as a (a.id)}
				<li>
					<a href="exports/archive/{a.id}">{formatTime(a.at)}</a>
					<span class="dim">{size(a.size)}</span>
				</li>
			{/each}
		</ul>
	{/if}
</section>

<style>
	.card {
		margin-bottom: 1.5rem;
	}
	.card h2 {
		margin-top: 0;
	}
	.opts {
		flex-wrap: wrap;
		gap: 1rem;
		align-items: center;
	}
	.opts label.row {
		gap: 0.5rem;
		align-items: center;
	}
	.check {
		display: inline-flex;
		gap: 0.4rem;
		align-items: center;
	}
	.buttons {
		gap: 0.5rem;
		flex-wrap: wrap;
	}
	.small {
		font-size: 0.9em;
	}
	.archives {
		margin: 1rem 0 0;
		padding-left: 1.2rem;
	}
	.archives li {
		margin: 0.25rem 0;
	}
	.archives .dim {
		margin-left: 0.5rem;
	}
</style>
