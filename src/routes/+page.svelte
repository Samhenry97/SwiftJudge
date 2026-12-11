<script lang="ts">
	import Pager from '#lib/components/Pager.svelte';
	import { ROLE_NAMES } from '#lib/format.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	type Row = (typeof data.contests)[number];

	const day = new Intl.DateTimeFormat('en', { dateStyle: 'medium' });
	const dayTime = new Intl.DateTimeFormat('en', {
		month: 'short',
		day: 'numeric',
		hour: 'numeric',
		minute: '2-digit'
	});
	const time = new Intl.DateTimeFormat('en', { hour: 'numeric', minute: '2-digit' });
	const sameDay = (a: number, b: number) =>
		new Date(a).toDateString() === new Date(b).toDateString();

	function status(c: Row) {
		if (c.state === 'closed') return 'Closed';
		return {
			permanent: 'Always open',
			before: 'Upcoming',
			running: 'Running',
			paused: 'Paused',
			over: 'Finished'
		}[c.phase];
	}

	/** "5h" or "2h 30m". */
	function length(ms: number) {
		const m = Math.round(ms / 60_000);
		const h = Math.floor(m / 60);
		return [h && `${h}h`, m % 60 && `${m % 60}m`].filter(Boolean).join(' ');
	}

	const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

	function details(c: Row) {
		const out: string[] = [];
		if (c.problems !== null) out.push(plural(c.problems, 'problem'));
		out.push(`${c.joinedCount} joined`);
		if (c.divisions) out.push(c.divisions);
		if (c.startsAt !== null) {
			if (c.state !== 'closed' && c.phase === 'before') {
				out.push(`Starts ${dayTime.format(c.startsAt)}`);
				if (c.durationMs !== null) out.push(length(c.durationMs));
			} else if (c.state !== 'closed' && c.phase === 'running' && c.endsAt !== null) {
				const at = sameDay(c.endsAt, data.now) ? time : dayTime;
				out.push(`Ends ${at.format(c.endsAt)}`);
			} else {
				out.push(day.format(c.startsAt));
			}
		}
		return out.join(' · ');
	}
</script>

<div class="wrap">
	{#if !data.viewer}
		<section class="intro">
			<h1>Programming contests, judged as you go</h1>
			<p class="lead">
				Teams submit code, judges run it against hidden tests, and the scoreboard updates live. Run
				a contest in a lab or online, for a class or a few hundred teams.
			</p>
			<div class="row">
				<a class="btn primary" href="/signup">Create an account</a>
				<a class="btn" href="/signin">Sign in</a>
			</div>
		</section>
	{/if}

	<h2>Contests</h2>
	{#if data.contests.length}
		<ul class="contests card">
			{#each data.contests as c (c.id)}
				<li>
					<div class="main">
						<a href="/c/{c.slug}">{c.name}</a>
						<span class="dim details">{details(c)}</span>
					</div>
					<span class="row tags">
						{#if c.role}
							<span class="tag mine">{ROLE_NAMES[c.role]}</span>
						{:else if c.joined}
							<span class="tag mine">Joined</span>
						{/if}
						<span class="tag dim" class:live={c.state !== 'closed' && c.phase === 'running'}>
							{status(c)}
						</span>
					</span>
				</li>
			{/each}
		</ul>
		<Pager info={data.pager} label="Contest pages" />
	{:else}
		<p class="dim">No open contests right now.</p>
	{/if}
</div>

<style>
	.intro {
		max-width: 40rem;
		margin-bottom: 2.5rem;
	}
	.intro h1 {
		font-size: 2.5rem;
	}
	.lead {
		font-size: 1.15rem;
		color: var(--text-dim);
	}
	.contests {
		list-style: none;
		padding: 0;
		margin: 0 0 1rem;
	}
	.contests li {
		display: flex;
		justify-content: space-between;
		align-items: center;
		gap: 1rem;
		padding: 0.9rem 1.25rem;
	}
	.contests li + li {
		border-top: 1px solid var(--line);
	}
	.main {
		display: flex;
		flex-direction: column;
		gap: 0.15rem;
		min-width: 0;
	}
	.contests a {
		font-weight: 700;
		font-family: var(--font-display);
		font-size: 1.1rem;
		color: var(--text);
	}
	.details {
		font-size: 0.9rem;
	}
	.tags {
		gap: 0.3rem;
		flex-wrap: wrap;
		justify-content: flex-end;
		flex-shrink: 0;
	}
	.mine {
		color: var(--accent);
	}
	.live {
		color: var(--sky);
	}
</style>
