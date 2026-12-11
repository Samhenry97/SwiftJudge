<script lang="ts">
	import { enhance } from '$app/forms';
	import { getFeed } from '#lib/feed.svelte.ts';
	import { formatClock } from '#lib/clock.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	const feed = getFeed();
	const msg = $derived(feed?.message ?? null);
	const clock = $derived(msg && feed ? feed.ticker.clock(msg.clock) : null);
	const base = $derived(`/c/${data.contest.slug}`);

	/** Each problem's status for this team, from its own submissions. */
	const status = $derived.by(() => {
		const out = new Map<string, 'solved' | 'pending' | 'tried'>();
		for (const s of msg?.team?.submissions ?? []) {
			const now = out.get(s.problemId);
			if (now === 'solved') continue;
			if (s.verdict === 'AC') out.set(s.problemId, 'solved');
			else if (s.verdict === null) out.set(s.problemId, 'pending');
			else if (!now) out.set(s.problemId, 'tried');
		}
		return out;
	});
	const LABEL = { solved: 'Solved', pending: 'Pending', tried: 'Tried' };
	const KIND: Record<string, string> = { interactive: 'Interactive', testbox: 'Test box' };
</script>

<svelte:head><title>{data.contest.name} · SwiftJudge</title></svelte:head>

{#if data.problems.length}
	<ul class="problems">
		{#each data.problems as p (p.id)}
			{@const st = status.get(p.id)}
			<li>
				<a class="card problem" href="{base}/p/{p.letter}">
					<span class="letter" style:--balloon={p.color ?? 'var(--line)'}>{p.letter}</span>
					<span class="title">{p.title}</span>
					{#if KIND[p.kind]}<span class="tag">{KIND[p.kind]}</span>{/if}
					{#if st}<span class="status {st}">{LABEL[st]}</span>{/if}
				</a>
			</li>
		{/each}
	</ul>
{:else if data.team && clock?.phase === 'before'}
	<section class="countdown">
		<p class="dim">The contest starts in</p>
		<p class="big num">{formatClock(clock.startsAt! - clock.now)}</p>
		<p class="dim">The problems show here when it starts.</p>
	</section>
{:else if data.team && data.contest.visibility === 'private' && !data.open}
	<p class="dim">The contest hasn't started yet. The problems show here when it does.</p>
{:else if data.team || data.staff}
	<p class="dim">No problems in this contest yet.</p>
{/if}

{#if data.canJoin}
	<section class="card join">
		<h2>Join this contest</h2>
		<p>You'll take part as a team of one, under your display name.</p>
		{#if form?.error}<p class="error" role="alert">{form.error}</p>{/if}
		<form method="POST" action="?/join" use:enhance class="row">
			{#if data.divisions.length}
				<label class="field">
					<span>Division</span>
					<select name="division" required>
						<option value="">Pick one</option>
						{#each data.divisions as d (d.id)}<option value={d.id}>{d.name}</option>{/each}
					</select>
				</label>
			{/if}
			<button class="btn primary">Join</button>
		</form>
	</section>
{:else if !data.signedIn && data.contest.visibility === 'open'}
	<p class="card">
		<a href="/signin?next=/c/{data.contest.slug}">Sign in</a> to join this contest.
	</p>
{/if}

<style>
	.problems {
		list-style: none;
		padding: 0;
		display: grid;
		gap: 0.6rem;
	}
	.problem {
		display: flex;
		align-items: center;
		gap: 0.9rem;
		color: var(--text);
		text-decoration: none;
	}
	.problem:hover .title {
		text-decoration: underline;
	}
	.letter {
		display: inline-grid;
		place-items: center;
		width: 2.2rem;
		height: 2.2rem;
		border-radius: 50%;
		border: var(--outline);
		box-shadow: inset 0 -0.35rem 0 var(--balloon);
		font-family: var(--font-display);
		font-weight: 800;
	}
	.title {
		font-weight: 600;
		flex: 1;
	}
	.status {
		font-family: var(--font-mono);
		font-weight: 700;
		font-size: 0.85rem;
	}
	.solved {
		color: var(--verdict-accepted);
	}
	.pending {
		color: var(--verdict-pending);
	}
	.tried {
		color: var(--verdict-wrong);
	}
	.countdown {
		text-align: center;
		padding: 3rem 0;
	}
	.big {
		font-family: var(--font-mono);
		font-size: 3.5rem;
		font-weight: 700;
		margin: 0.5rem 0;
	}
	.join {
		max-width: 32rem;
		margin-top: 2rem;
	}
	.join form {
		gap: 0.75rem;
		align-items: flex-end;
	}
</style>
