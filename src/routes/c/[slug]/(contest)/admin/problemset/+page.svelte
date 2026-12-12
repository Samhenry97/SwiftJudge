<script lang="ts">
	import { enhance } from '$app/forms';
	import { formatTime } from '#lib/format.ts';
	import { COVER_LIMITS } from '#lib/cover.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	let busy = $state<string | null>(null);
	const q = (id: string | null, grey = false) => {
		const p = new URLSearchParams();
		if (id) p.set('division', id);
		if (grey) p.set('grey', '1');
		const s = p.toString();
		return s ? `?${s}` : '';
	};
	const LOGO_TYPES = 'image/png,image/jpeg,image/gif,image/webp,image/svg+xml';

	/** Shows "Saving…" on the button that sent the form, and keeps typed values on errors. */
	const track = (key: string) => () => {
		busy = key;
		return async ({ update }: { update: (o?: { reset?: boolean }) => Promise<void> }) => {
			await update({ reset: false });
			busy = null;
		};
	};
	const trackAndReset = (key: string) => () => {
		busy = key;
		return async ({
			update,
			result
		}: {
			update: (o?: { reset?: boolean }) => Promise<void>;
			result: { type: string };
		}) => {
			await update({ reset: result.type === 'success' });
			busy = null;
		};
	};
</script>

<svelte:head><title>Problemset · {data.contest.name}</title></svelte:head>

{#if form?.error}<p class="error" role="alert">{form.error}</p>{/if}
{#if form?.done}<p class="notice" role="status">{form.done}</p>{/if}

<p class="dim intro">
	Lock the problemset once the problems are ready. That prints a PDF with a cover page and each
	problem on its own page, and keeps it here. Editing a problem or the cover afterwards marks the
	PDF out of date, so lock again before you print.
</p>

{#each data.parts as p (p.divisionId)}
	<section class="card part">
		<h2>{p.name ?? 'Problemset'}</h2>
		<p class="dim">
			{p.letters.length
				? `Problems ${p.letters.join(', ')}`
				: 'No problems yet. Add some on the Problems tab.'}
		</p>
		{#if p.lock}
			{#if p.lock.stale.length}
				<p class="warn" role="status">
					The PDF is out of date: {p.lock.stale.join(', ')}. Lock again to print a new one.
				</p>
			{/if}
			<p>
				Locked {formatTime(p.lock.at)} by {p.lock.by}.
				<a href="problemset/pdf/{p.lock.id}" target="_blank" rel="noopener">Open the PDF</a>
				<span class="dim">({Math.max(1, Math.round(p.lock.size / 1024))} KB)</span>
			</p>
		{/if}
		<div class="row actions">
			<form method="POST" action="?/lock" use:enhance={track(`lock:${p.divisionId ?? 'all'}`)}>
				<input type="hidden" name="division" value={p.divisionId ?? ''} />
				<button class="btn primary" disabled={busy !== null || !p.letters.length}>
					{busy === `lock:${p.divisionId ?? 'all'}`
						? 'Printing…'
						: p.lock
							? 'Lock again'
							: 'Lock and print'}
				</button>
			</form>
			<a class="btn" href="problemset/preview{q(p.divisionId)}" target="_blank" rel="noopener">
				Preview
			</a>
			<a
				class="btn"
				href="problemset/preview{q(p.divisionId, true)}"
				target="_blank"
				rel="noopener"
				title="How it prints on a black and white printer"
			>
				Preview in greyscale
			</a>
		</div>
	</section>
{/each}

<section class="card">
	<h2>Cover page</h2>
	<form method="POST" action="?/cover" use:enhance={track('cover')}>
		<label class="check">
			<input type="checkbox" name="show" checked={data.cover.show} /> Print a cover page
		</label>
		<label class="field">
			<span>Subtitle</span>
			<input
				name="subtitle"
				value={data.cover.subtitle}
				maxlength={COVER_LIMITS.subtitle}
				placeholder="Regional final, Duke University"
			/>
		</label>
		<label class="field">
			<span>Instructions</span>
			<textarea
				name="instructions"
				maxlength={COVER_LIMITS.instructions}
				rows="5"
				placeholder="Rules or what to do first. Markdown works.">{data.cover.instructions}</textarea
			>
			<small>Printed under the problem list. Keep it short enough to fit on the one page.</small>
		</label>
		<label class="field">
			<span>Warning</span>
			<input name="banner" value={data.cover.banner} maxlength={COVER_LIMITS.banner} />
			<small>Printed large in a box. Leave it empty for none.</small>
		</label>
		<label class="check">
			<input type="checkbox" name="doubleSided" checked={data.cover.doubleSided} /> Printing double-sided
		</label>
		<p class="dim hint">
			Leaves the back of the cover blank, so nobody reads problem A through the paper, and starts
			each problem on a right-hand page.
		</p>
		<button class="btn primary" disabled={busy !== null}>
			{busy === 'cover' ? 'Saving…' : 'Save cover'}
		</button>
	</form>
</section>

<section class="card">
	<h2>Sponsors</h2>
	<p class="dim">
		Sponsors print on the cover and the printed standings, in this order. The projector shows them
		before the contest starts and once the final results are out. Tick "Large" for a headline
		sponsor.
	</p>

	{#if data.sponsors.length}
		<ul class="sponsors">
			{#each data.sponsors as s, i (s.id)}
				<li>
					<img src={s.logo} alt="" />
					<form
						class="edit"
						method="POST"
						action="?/updateSponsor"
						enctype="multipart/form-data"
						use:enhance={track(`edit:${s.id}`)}
					>
						<input type="hidden" name="id" value={s.id} />
						<label class="field">
							<span>Name</span>
							<input name="name" value={s.name} maxlength="100" required />
						</label>
						<label class="field">
							<span>Link</span>
							<input name="url" value={s.url ?? ''} maxlength="500" placeholder="Optional" />
						</label>
						<label class="field">
							<span>New logo</span>
							<input type="file" name="logo" accept={LOGO_TYPES} />
						</label>
						<div class="row">
							<label class="check">
								<input type="checkbox" name="large" checked={s.large} /> Large
							</label>
							<button class="btn small" disabled={busy !== null}>
								{busy === `edit:${s.id}` ? 'Saving…' : 'Save'}
							</button>
						</div>
					</form>
					<div class="row tools">
						<form method="POST" action="?/moveSponsor" use:enhance={track(`move:${s.id}`)}>
							<input type="hidden" name="id" value={s.id} />
							<input type="hidden" name="by" value="-1" />
							<button class="btn small" disabled={busy !== null || i === 0}>Up</button>
						</form>
						<form method="POST" action="?/moveSponsor" use:enhance={track(`move:${s.id}`)}>
							<input type="hidden" name="id" value={s.id} />
							<input type="hidden" name="by" value="1" />
							<button class="btn small" disabled={busy !== null || i === data.sponsors.length - 1}>
								Down
							</button>
						</form>
						<form
							method="POST"
							action="?/removeSponsor"
							use:enhance={(e) => {
								if (!confirm(`Remove ${s.name}?`)) return e.cancel();
								return track(`remove:${s.id}`)();
							}}
						>
							<input type="hidden" name="id" value={s.id} />
							<button class="btn small danger" disabled={busy !== null}>Remove</button>
						</form>
					</div>
				</li>
			{/each}
		</ul>
	{/if}

	<form
		class="add"
		method="POST"
		action="?/addSponsor"
		enctype="multipart/form-data"
		use:enhance={trackAndReset('add')}
	>
		<h3>Add a sponsor</h3>
		<div class="row fields">
			<label class="field">
				<span>Name</span>
				<input name="name" maxlength="100" required />
			</label>
			<label class="field">
				<span>Link</span>
				<input name="url" maxlength="500" placeholder="Optional" />
			</label>
			<label class="field">
				<span>Logo</span>
				<input type="file" name="logo" accept={LOGO_TYPES} required />
			</label>
		</div>
		<div class="row">
			<label class="check"><input type="checkbox" name="large" /> Large</label>
			<button class="btn primary" disabled={busy !== null}>
				{busy === 'add' ? 'Adding…' : 'Add sponsor'}
			</button>
		</div>
		<p class="dim hint">
			PNG, JPEG, GIF, WebP or SVG, up to 2 MB. Transparent backgrounds print best.
		</p>
	</form>
</section>

<style>
	.intro {
		max-width: 46rem;
	}
	.part,
	.card {
		margin-bottom: 1.25rem;
	}
	h2 {
		margin-top: 0;
	}
	.warn {
		padding: 0.5rem 0.75rem;
		border: var(--outline);
		border-radius: var(--radius);
		background: color-mix(in srgb, var(--sun) 20%, var(--surface));
	}
	.actions {
		gap: 0.5rem;
		flex-wrap: wrap;
	}
	form > .check {
		display: block;
		margin-bottom: 0.75rem;
	}
	.hint {
		font-size: 0.9rem;
		margin: 0.25rem 0 1rem;
	}
	.sponsors {
		list-style: none;
		padding: 0;
		margin: 0 0 1.5rem;
	}
	.sponsors li {
		display: grid;
		grid-template-columns: 8rem 1fr;
		gap: 0.5rem 1rem;
		padding: 1rem 0;
		border-top: var(--outline);
	}
	.sponsors img {
		width: 8rem;
		height: 4rem;
		object-fit: contain;
		background: #fff;
		border: var(--outline);
		border-radius: var(--radius);
		padding: 0.35rem;
	}
	.edit {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(12rem, 1fr));
		gap: 0 0.75rem;
		align-items: end;
	}
	.edit .field {
		margin-bottom: 0.5rem;
	}
	.edit .row {
		margin-bottom: 0.5rem;
	}
	.tools {
		grid-column: 2;
		gap: 0.4rem;
	}
	.add h3 {
		margin: 0 0 0.5rem;
	}
	.add .fields {
		align-items: start;
	}
	.add .fields .field {
		flex: 1 1 12rem;
	}
</style>
