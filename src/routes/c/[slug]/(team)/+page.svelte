<script lang="ts">
	import { enhance } from '$app/forms';
	import ProblemLetter from '#lib/components/ProblemLetter.svelte';
	import SuccessRate from '#lib/components/SuccessRate.svelte';
	import VerdictTag from '#lib/components/VerdictTag.svelte';
	import { getFeed } from '#lib/feed.svelte.ts';
	import { formatClock } from '#lib/clock.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	const feed = getFeed();
	const msg = $derived(feed?.message ?? null);
	const clock = $derived(msg && feed ? feed.ticker.clock(msg.clock) : null);
	const base = $derived(`/c/${data.contest.slug}`);

	/**
	 * Each problem's result for this team, as on the practice list: Accepted once solved, otherwise
	 * its latest submission, which may still be judging.
	 */
	const mine = $derived.by(() => {
		const byId = new Map(data.mine.map((s) => [s.id, s]));
		for (const s of msg?.team?.submissions ?? []) byId.set(s.id, s);
		const out = new Map<string, { verdict: string | null; at: number }>();
		for (const s of byId.values()) {
			const now = out.get(s.problemId);
			if (now?.verdict === 'AC') continue;
			if (s.verdict === 'AC' || !now || s.createdAt > now.at)
				out.set(s.problemId, { verdict: s.verdict, at: s.createdAt });
		}
		return out;
	});
	const KIND: Record<string, string> = {
		standard: 'Standard',
		interactive: 'Interactive',
		testbox: 'Test box'
	};
	const showKind = $derived(data.problems.some((p) => p.kind !== 'standard'));
	const stats = $derived(msg?.stats ?? {});
</script>

<svelte:head><title>{data.contest.name} · SwiftJudge</title></svelte:head>

{#if data.problems.length}
	<div class="table-wrap">
		<table class="table">
			<thead>
				<tr>
					<th>Problem</th>
					{#if showKind}<th>Kind</th>{/if}
					<th class="num">Solves</th>
					<th class="num">Success</th>
					{#if data.team}<th>You</th>{/if}
				</tr>
			</thead>
			<tbody>
				{#each data.problems as p (p.id)}
					{@const m = mine.get(p.id)}
					{@const s = stats[p.id]}
					<tr>
						<td>
							<a class="problem" href="{base}/p/{p.letter}">
								<ProblemLetter letter={p.letter} index={p.index} />
								<span class="title">{p.title}</span>
							</a>
						</td>
						{#if showKind}<td>{KIND[p.kind]}</td>{/if}
						<td class="num">{s?.solved ?? 0}</td>
						<td class="num">
							<SuccessRate solved={s?.solved ?? 0} tried={s?.tried ?? 0} who="teams" />
						</td>
						{#if data.team}<td>
								{#if m}<VerdictTag
										verdict={m.verdict}
										state={m.verdict ? 'done' : 'judging'}
										code
									/>{/if}
							</td>{/if}
					</tr>
				{/each}
			</tbody>
		</table>
	</div>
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
	.problem {
		display: inline-flex;
		align-items: center;
		gap: 0.75rem;
		color: var(--text);
		text-decoration: none;
	}
	.problem:hover .title {
		text-decoration: underline;
	}
	.title {
		font-weight: 600;
	}
	.table td {
		vertical-align: middle;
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
