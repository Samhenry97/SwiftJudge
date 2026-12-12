<script lang="ts">
	import Avatar from '#lib/components/Avatar.svelte';
	import ContestList from '#lib/components/ContestList.svelte';
	import DifficultyMeter from '#lib/components/DifficultyMeter.svelte';
	import Logo from '#lib/components/Logo.svelte';
	import VerdictTag from '#lib/components/VerdictTag.svelte';
	import { VERDICT_LABELS, VERDICT_MARKS, type Verdict } from '#lib/verdicts.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	const v = $derived(data.viewer?.kind === 'account' ? data.viewer : null);
	const d = $derived(data.dashboard);
	const share = $derived(
		d && d.practice.total ? Math.min(100, (d.practice.solved / d.practice.total) * 100) : 0
	);

	const when = new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric' });
	/** Example results for the hero, shown like the real result card, with shorter lines. */
	const SHOWN: { verdict: Verdict; color: string; line: string }[] = [
		{ verdict: 'AC', color: 'var(--verdict-accepted)', line: 'Your code passed every test.' },
		{ verdict: 'WA', color: 'var(--verdict-wrong)', line: "Your output didn't match." }
	];

	const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
</script>

<svelte:head>
	<title>SwiftJudge</title>
</svelte:head>

{#if v && d}
	<div class="wrap dash">
		<section class="banner">
			<div class="who">
				<Avatar src={v.avatar} size={64} />
				<div>
					<p class="hello">Welcome back</p>
					<h1>{v.displayName}</h1>
				</div>
			</div>
			<dl class="stats">
				<div>
					<dt>Solved</dt>
					<dd>
						<span class="big num">{d.practice.solved}</span>
						{#if d.practice.total}<span class="of">of {d.practice.total}</span>{/if}
					</dd>
					<span class="bar" aria-hidden="true"><span style:width="{share}%"></span></span>
				</div>
				<div>
					<dt>Submissions</dt>
					<dd><span class="big num">{d.practice.sent}</span></dd>
				</div>
				<div>
					<dt>Contests</dt>
					<dd><span class="big num">{d.mineTotal}</span></dd>
				</div>
			</dl>
			<div class="swift" aria-hidden="true"><Logo size={140} blink /></div>
		</section>

		<div class="grid">
			<div class="col">
				<section>
					<div class="head">
						<h2>Your contests</h2>
						{#if d.mineTotal > d.mine.length}<a href="/contests">See all</a>{/if}
					</div>
					{#if d.mine.length}
						<ContestList contests={d.mine} now={data.now} />
					{:else}
						<p class="empty card dim">
							You haven't joined a contest yet. Contests you join or help run show up here.
						</p>
					{/if}
				</section>

				{#if data.open.length}
					<section>
						<div class="head">
							<h2>Open to join</h2>
							<a href="/contests">All contests</a>
						</div>
						<ContestList contests={data.open} now={data.now} />
					</section>
				{/if}
			</div>

			<div class="col">
				<section>
					<div class="head">
						<h2>Practice</h2>
						<a href="/practice">Archive</a>
					</div>
					<div class="card practice">
						{#if d.practice.unsolved.length}
							<h3>Keep going</h3>
							<ul class="plain">
								{#each d.practice.unsolved as p (p.slug)}
									<li>
										<a href="/practice/{p.slug}">{p.title}</a>
										<VerdictTag verdict={p.status} code />
									</li>
								{/each}
							</ul>
						{/if}

						{#if d.practice.next.length}
							<h3>Try next</h3>
							<ul class="plain">
								{#each d.practice.next as p (p.slug)}
									<li>
										<a href="/practice/{p.slug}">{p.title}</a>
										{#if p.difficulty}<DifficultyMeter level={p.difficulty} showName={false} />{/if}
									</li>
								{/each}
							</ul>
						{:else if !d.practice.unsolved.length}
							<p class="dim">
								{d.practice.total && d.practice.solved >= d.practice.total
									? 'You solved every problem in the archive.'
									: 'No problems in the archive yet.'}
							</p>
						{/if}

						{#if d.practice.recent.length}
							<h3>Recent submissions</h3>
							<ul class="plain">
								{#each d.practice.recent as s (s.id)}
									<li>
										<a href="/practice/s/{s.id}">{s.title}</a>
										<span class="row end">
											<span class="dim small">{when.format(s.createdAt)}</span>
											<VerdictTag
												verdict={s.verdict}
												state={s.state}
												published={s.published}
												code
											/>
										</span>
									</li>
								{/each}
							</ul>
							<a class="small" href="/practice/submissions">All your submissions</a>
						{/if}
					</div>
				</section>
			</div>
		</div>
	</div>
{:else}
	<div class="wrap">
		<section class="hero">
			<div class="pitch">
				<h1>Programming contests, <span class="hi">judged in seconds</span></h1>
				<p class="lead">
					Submit your code, the judge runs it against hidden tests, and you see the result live.
					Practice on problems from past contests or run your own.
				</p>
				<div class="row">
					<a class="btn primary big-btn" href="/signup">Create an account</a>
					<a class="btn big-btn" href="/practice">Try a problem</a>
				</div>
			</div>

			<!-- Small copies of the result card a submission shows (solve/ResultCard.svelte). -->
			<div class="art" aria-hidden="true">
				<div class="tile">
					<span class="trail t1"></span>
					<span class="trail t2"></span>
					<span class="trail t3"></span>
					<span class="bird"><Logo size={240} blink /></span>
				</div>
				{#each SHOWN as r, i (r.verdict)}
					<div class="mini done c{i + 1}" style:--c={r.color}>
						<div class="verdict">
							<span class="vmark">
								{#if r.verdict === 'AC'}
									<svg viewBox="0 0 24 24" width="16" height="16">
										<path d="M5 12.5l4.5 4.5L19 7.5" />
									</svg>
								{:else}
									{VERDICT_MARKS[r.verdict]}
								{/if}
							</span>
							<div>
								<b>{VERDICT_LABELS[r.verdict]}</b>
								<span class="line">{r.line}</span>
							</div>
						</div>
						<div class="track"><div class="fill" style:width="100%"></div></div>
					</div>
				{/each}
				<div class="mini c3" style:--c="var(--verdict-pending)">
					<div class="phase"><span>Running tests</span><span class="num dim">64%</span></div>
					<div class="track"><div class="fill active running"></div></div>
				</div>
			</div>
		</section>

		<section class="features">
			<div class="feature card">
				<h3>Run contests</h3>
				<p>
					Pick problems from the archive, import your teams from a CSV and print their login sheets.
					Running it again next year? Copy the contest and keep its problems and settings.
				</p>
			</div>
			<div class="feature card">
				<h3>Share results</h3>
				<p>
					The scoreboard updates live for teams, judges and anyone with the audience link. Put it on
					a projector for the room.
				</p>
			</div>
			<div class="feature card">
				<h3>Practice any time</h3>
				<p>
					Solve {data.problems ? plural(data.problems, 'problem') : 'problems'} from past contests at
					your own pace. Search by topic or difficulty, try your code on the samples first, and keep track
					of what you've solved.
				</p>
			</div>
		</section>

		{#if data.open.length}
			<section>
				<div class="head">
					<h2>On now</h2>
					<a href="/contests">All contests</a>
				</div>
				<ContestList contests={data.open} now={data.now} />
			</section>
		{/if}
	</div>
{/if}

<style>
	/* Shared */
	.head {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		gap: 1rem;
		margin-top: 1.75rem;
	}
	.head h2 {
		margin: 0 0 0.75rem;
	}
	.head a {
		font-weight: 600;
		font-size: 0.9rem;
	}

	/*
	 * The brand tile: the favicon's dark teal and green. Dark mode drops it a shade so it stands
	 * off the page.
	 */
	.tile,
	.banner {
		--tile: light-dark(var(--teal-900), var(--teal-950));
		background: var(--tile);
		color: var(--cream);
		border: var(--outline);
		border-radius: calc(var(--radius) * 2);
		box-shadow: 4px 4px 0 var(--ink);
	}

	/* Signed out */
	.hero {
		display: grid;
		grid-template-columns: 1.1fr 1fr;
		align-items: center;
		gap: 3rem;
		padding: 1.5rem 0 2.5rem;
	}
	.hero h1 {
		font-size: clamp(2.4rem, 5vw, 3.6rem);
		font-weight: 800;
		letter-spacing: -0.025em;
		line-height: 1.05;
		margin-bottom: 1.25rem;
	}
	.hi {
		color: var(--accent);
	}
	.lead {
		font-size: 1.15rem;
		color: var(--text-dim);
		max-width: 34rem;
		margin-bottom: 1.75rem;
	}
	.big-btn {
		padding: 0.7rem 1.2rem;
		font-size: 1rem;
	}
	.art {
		position: relative;
		padding: 1.5rem 2rem 2.5rem 1rem;
	}
	/* In light mode the hero tile goes pale green with a dark green swift. */
	.tile {
		--tile: light-dark(#e3eedb, var(--teal-950));
		color: var(--text);
		position: relative;
		aspect-ratio: 1;
		max-width: 26rem;
		margin-left: auto;
		display: grid;
		place-items: center;
		overflow: hidden;
		background-image: radial-gradient(
			circle at 60% 45%,
			color-mix(in srgb, var(--accent-fill) 22%, transparent),
			transparent 60%
		);
		background-color: var(--tile);
	}
	.bird {
		width: 42%;
		color: light-dark(var(--accent), var(--accent-fill));
		animation: glide 5s ease-in-out infinite;
		filter: drop-shadow(0 10px 24px light-dark(rgb(16 38 44 / 0.2), rgb(0 0 0 / 0.35)));
	}
	.bird :global(svg) {
		display: block;
		width: 100%;
		height: auto;
	}
	@keyframes glide {
		50% {
			transform: translate(6px, -8px) rotate(-2deg);
		}
	}
	.trail {
		position: absolute;
		right: 72%;
		height: 5px;
		border-radius: 4px;
		background: linear-gradient(90deg, transparent, light-dark(var(--accent), var(--accent-fill)));
		animation: streak 2.4s linear infinite;
	}
	.t1 {
		top: 41%;
		width: 30%;
	}
	.t2 {
		top: 50%;
		width: 45%;
		animation-delay: -0.8s;
	}
	.t3 {
		top: 59%;
		width: 25%;
		animation-delay: -1.6s;
	}
	@keyframes streak {
		from {
			transform: translateX(0);
			opacity: 0;
		}
		25% {
			opacity: 0.8;
		}
		to {
			transform: translateX(-70%);
			opacity: 0;
		}
	}
	.mini {
		position: absolute;
		width: 16.5rem;
		padding: 0.75rem 0.85rem;
		background: var(--surface);
		color: var(--text);
		border: var(--outline);
		border-radius: var(--radius);
		box-shadow: var(--shadow);
		font-size: 0.85rem;
		line-height: 1.4;
		animation: float 6s ease-in-out infinite;
	}
	.mini.done {
		box-shadow: 3px 3px 0 var(--c);
	}
	.c1 {
		top: 0;
		left: 0;
	}
	.c2 {
		bottom: 0;
		left: 1rem;
		animation-delay: -2s;
	}
	.c3 {
		top: 40%;
		right: 0;
		width: 11.25rem;
		animation-delay: -4s;
	}
	@keyframes float {
		50% {
			transform: translateY(-6px);
		}
	}
	.verdict {
		display: flex;
		gap: 0.6rem;
		align-items: flex-start;
		margin-bottom: 0.55rem;
	}
	.verdict b {
		display: block;
		font-family: var(--font-display);
		font-size: 1.05rem;
		color: var(--c);
	}
	.line {
		display: block;
	}
	.vmark {
		flex: none;
		display: grid;
		place-items: center;
		width: 1.7rem;
		height: 1.7rem;
		border-radius: 50%;
		border: var(--outline);
		background: var(--c);
		color: light-dark(white, var(--teal-950));
		font-weight: 800;
	}
	.vmark svg {
		fill: none;
		stroke: currentColor;
		stroke-width: 3;
		stroke-linecap: round;
		stroke-linejoin: round;
	}
	.phase {
		display: flex;
		justify-content: space-between;
		font-weight: 600;
		margin-bottom: 0.45rem;
	}
	.track {
		height: 0.6rem;
		border: var(--outline);
		border-radius: 999px;
		background: var(--surface-sunk);
		overflow: hidden;
	}
	.fill {
		height: 100%;
		background: var(--c);
		border-radius: 999px;
	}
	.fill.active {
		background-image: repeating-linear-gradient(
			-45deg,
			transparent 0 0.4rem,
			color-mix(in srgb, white 22%, transparent) 0.4rem 0.8rem
		);
		background-size: 1.13rem 100%;
		animation: stripes 700ms linear infinite;
	}
	.fill.running {
		width: 64%;
	}
	@keyframes stripes {
		to {
			background-position: 1.13rem 0;
		}
	}
	.features {
		display: grid;
		grid-template-columns: repeat(3, 1fr);
		gap: 1.25rem;
	}
	.feature h3 {
		font-size: 1.15rem;
	}
	.feature p {
		margin: 0;
		color: var(--text-dim);
	}
	.feature {
		border-top: 4px solid var(--accent-fill);
	}

	/* Signed in */
	.banner {
		position: relative;
		overflow: hidden;
		padding: 1.75rem 2rem;
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 1.5rem 3rem;
		min-height: 11rem;
	}
	.who {
		display: flex;
		align-items: center;
		gap: 1rem;
		position: relative;
		z-index: 1;
	}
	.who :global(.avatar) {
		border: 2px solid var(--accent-fill);
	}
	.hello {
		margin: 0;
		color: var(--cream-dim);
		font-weight: 600;
	}
	.banner h1 {
		margin: 0;
		font-size: clamp(1.8rem, 4vw, 2.6rem);
		font-weight: 800;
		letter-spacing: -0.02em;
	}
	.stats {
		display: flex;
		gap: 2.25rem;
		margin: 0 10rem 0 0;
		position: relative;
		z-index: 1;
	}
	.stats dt {
		font-size: 0.8rem;
		text-transform: uppercase;
		letter-spacing: 0.06em;
		color: var(--cream-dim);
		font-weight: 600;
	}
	.stats dd {
		margin: 0;
		display: flex;
		align-items: baseline;
		gap: 0.35rem;
	}
	.big {
		font-family: var(--font-display);
		font-size: 2.2rem;
		font-weight: 800;
		line-height: 1.1;
		color: var(--accent-fill);
	}
	.of {
		color: var(--cream-dim);
	}
	.bar {
		display: block;
		width: 7rem;
		height: 5px;
		border-radius: 5px;
		margin-top: 0.3rem;
		background: rgb(255 255 255 / 0.12);
		overflow: hidden;
	}
	.bar span {
		display: block;
		height: 100%;
		background: var(--accent-fill);
	}
	/* The swift sits at the banner's right end. */
	.swift {
		position: absolute;
		right: 2rem;
		top: 50%;
		translate: 0 -50%;
		color: var(--accent-fill);
		opacity: 0.95;
		pointer-events: none;
	}
	.grid {
		display: grid;
		grid-template-columns: 1.4fr 1fr;
		gap: 0 2rem;
		align-items: start;
	}
	.empty {
		margin: 0;
	}
	.practice h3 {
		font-size: 0.8rem;
		text-transform: uppercase;
		letter-spacing: 0.06em;
		color: var(--text-dim);
		margin: 0 0 0.4rem;
	}
	.practice ul + h3,
	.practice ul + a,
	.practice p + h3 {
		margin-top: 1.1rem;
	}
	.practice > a {
		display: inline-block;
	}
	.plain {
		list-style: none;
		margin: 0;
		padding: 0;
	}
	.plain li {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.75rem;
		padding: 0.35rem 0;
	}
	.plain li + li {
		border-top: 1px solid var(--line);
	}
	.plain a {
		color: var(--text);
		font-weight: 600;
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.end {
		gap: 0.5rem;
		flex-wrap: nowrap;
	}
	.small {
		font-size: 0.85rem;
	}

	@media (max-width: 56rem) {
		.hero,
		.grid {
			grid-template-columns: 1fr;
		}
		.art {
			max-width: 26rem;
			margin: 0 auto;
			width: 100%;
		}
		.features {
			grid-template-columns: 1fr;
		}
	}
	@media (max-width: 30rem) {
		.art {
			padding: 2.5rem 0.5rem 3.5rem;
		}
		.mini {
			width: 13rem;
			font-size: 0.75rem;
			padding: 0.55rem 0.65rem;
		}
		.c3 {
			display: none;
		}
		.stats {
			margin-right: 0;
			flex-wrap: wrap;
			gap: 1rem 1.75rem;
		}
		.banner {
			padding: 1.5rem;
		}
		.swift {
			opacity: 0.18;
		}
	}
</style>
