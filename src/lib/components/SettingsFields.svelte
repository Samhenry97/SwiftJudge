<script lang="ts">
	/**
	 * Fields for contest or problem settings. Empty fields inherit, and the placeholder shows the
	 * value they inherit. Read on the server by `src/lib/server/settings-form.ts`.
	 */
	import type { ContestOverrides, Settings } from '#lib/settings.ts';
	import { PUBLISHABLE_VERDICTS, VERDICTS, VERDICT_NAMES } from '#lib/verdicts.ts';

	type Props = {
		level: 'contest' | 'problem';
		/** What this level has set. */
		own: ContestOverrides;
		/** What applies when a field is empty. */
		inherited: Settings;
		/** Where inherited values come from, for the hint. */
		inheritedFrom: string;
		/** Contest level: every language, with whether the site has it on. */
		languages?: { id: string; name: string; enabled: boolean }[];
		/** Problem level: show test box fields. */
		testbox?: boolean;
	};
	let { level, own, inherited, inheritedFrom, languages = [], testbox = false }: Props = $props();

	const yesNo = (b: boolean) => (b ? 'Yes' : 'No');
	const tol = (v: number | null) => (v === null ? 'off' : String(v));
	const warmText = (v: number | null) => (v === null ? 'all' : String(v));
	const attemptsCustom = $derived(own.attemptVerdicts !== undefined);
	const attempts = $derived(own.attemptVerdicts ?? inherited.attemptVerdicts);
	const disabled = $derived(new Set(own.disabledLanguages ?? []));
	let customAttempts = $state(false);
	$effect.pre(() => {
		customAttempts = attemptsCustom;
	});
</script>

<p class="dim hint">Leave a field empty to use the {inheritedFrom} value, shown in grey.</p>

<fieldset>
	<legend>Limits</legend>
	<div class="grid">
		<label class="field">
			<span>Time limit (seconds of CPU time)</span>
			<input
				name="timeLimit"
				inputmode="decimal"
				placeholder={String(inherited.timeLimitMs / 1000)}
				value={own.timeLimitMs !== undefined ? own.timeLimitMs / 1000 : ''}
			/>
		</label>
		<label class="field">
			<span>Time limit applies</span>
			<select name="timeLimitMode" value={own.timeLimitMode ?? ''}>
				<option value="">
					Inherit ({inherited.timeLimitMode === 'total' ? 'total' : 'per test'})
				</option>
				<option value="per_test">Per test</option>
				<option value="total">Total across tests</option>
			</select>
		</label>
		<label class="field">
			<span>Memory limit (MB)</span>
			<input
				name="memoryLimitMb"
				inputmode="numeric"
				placeholder={String(inherited.memoryLimitMb)}
				value={own.memoryLimitMb ?? ''}
			/>
		</label>
		<label class="field">
			<span>Output limit (MB)</span>
			<input
				name="outputLimitMb"
				inputmode="decimal"
				placeholder={String(inherited.outputLimitKb / 1024)}
				value={own.outputLimitKb !== undefined ? own.outputLimitKb / 1024 : ''}
			/>
		</label>
	</div>
	<p class="dim small">Each language's time and memory factors apply on top of these.</p>
</fieldset>

<fieldset>
	<legend>Comparing output</legend>
	<div class="grid">
		<label class="field">
			<span>Accept trailing spaces and line ending differences</span>
			<select
				name="lenientWhitespace"
				value={own.comparison?.lenientWhitespace === undefined
					? ''
					: own.comparison.lenientWhitespace
						? 'yes'
						: 'no'}
			>
				<option value="">Inherit ({yesNo(inherited.comparison.lenientWhitespace)})</option>
				<option value="yes">Yes</option>
				<option value="no">No, call it Presentation Error</option>
			</select>
		</label>
		<label class="field">
			<span>Absolute float tolerance</span>
			<input
				name="floatAbs"
				placeholder={tol(inherited.comparison.floatAbs)}
				value={own.comparison?.floatAbs === undefined ? '' : tol(own.comparison.floatAbs)}
			/>
		</label>
		<label class="field">
			<span>Relative float tolerance</span>
			<input
				name="floatRel"
				placeholder={tol(inherited.comparison.floatRel)}
				value={own.comparison?.floatRel === undefined ? '' : tol(own.comparison.floatRel)}
			/>
		</label>
	</div>
	<p class="dim small">Enter a tolerance like 1e-6, or "off" to compare numbers exactly.</p>
</fieldset>

<fieldset>
	<legend>Publishing verdicts</legend>
	<p class="dim small">Held verdicts wait for a judge. Judging Error is always held.</p>
	<div class="grid">
		{#each PUBLISHABLE_VERDICTS as v (v)}
			<label class="field">
				<span>{VERDICT_NAMES[v]}</span>
				<select name="publish.{v}" value={own.publish?.[v] ?? ''}>
					<option value="">Inherit ({inherited.publish[v] === 'auto' ? 'auto' : 'hold'})</option>
					<option value="auto">Auto</option>
					<option value="hold">Hold</option>
				</select>
			</label>
		{/each}
	</div>
</fieldset>

<fieldset>
	<legend>Scoring</legend>
	<div class="grid">
		<label class="field">
			<span>Points</span>
			<input
				name="points"
				inputmode="numeric"
				placeholder={String(inherited.points)}
				value={own.points ?? ''}
			/>
		</label>
		<label class="field">
			<span>Sample tie-breaker</span>
			<select
				name="sampleTieBreaker"
				value={own.sampleTieBreaker === undefined ? '' : own.sampleTieBreaker ? 'yes' : 'no'}
			>
				<option value="">Inherit ({yesNo(inherited.sampleTieBreaker)})</option>
				<option value="yes">Yes</option>
				<option value="no">No</option>
			</select>
		</label>
		{#if level === 'contest'}
			<label class="field">
				<span>Penalty minutes per rejected attempt</span>
				<input
					name="penaltyMinutes"
					inputmode="numeric"
					placeholder={String(inherited.penaltyMinutes)}
					value={own.penaltyMinutes ?? ''}
				/>
			</label>
		{/if}
	</div>
	{#if level === 'contest'}
		<label class="check">
			<input
				type="checkbox"
				name="attemptVerdicts.custom"
				value="yes"
				bind:checked={customAttempts}
			/>
			Choose which verdicts count as attempts
		</label>
		{#if customAttempts}
			<div class="checks">
				{#each VERDICTS.filter((v) => v !== 'AC' && v !== 'JE') as v (v)}
					<label class="check">
						<input type="checkbox" name="attempt.{v}" checked={attempts.includes(v)} />
						{VERDICT_NAMES[v]}
					</label>
				{/each}
			</div>
		{:else}
			<p class="dim small">
				Counting as attempts: {inherited.attemptVerdicts.map((v) => VERDICT_NAMES[v]).join(', ')}.
			</p>
		{/if}
	{/if}
</fieldset>

{#if level === 'contest' || testbox}
	<fieldset>
		<legend>Test box problems</legend>
		<div class="grid">
			<label class="field">
				<span>Query cap per team</span>
				<input
					name="queryCap"
					placeholder={inherited.testbox.queryCap === null
						? 'none'
						: String(inherited.testbox.queryCap)}
					value={own.testbox?.queryCap === undefined
						? ''
						: own.testbox.queryCap === null
							? 'none'
							: own.testbox.queryCap}
				/>
			</label>
			<label class="field">
				<span>Penalty minutes per query</span>
				<input
					name="queryPenaltyMinutes"
					inputmode="numeric"
					placeholder={String(inherited.testbox.queryPenaltyMinutes)}
					value={own.testbox?.queryPenaltyMinutes ?? ''}
				/>
			</label>
		</div>
	</fieldset>
{/if}

{#if level === 'contest'}
	<fieldset>
		<legend>Rate limits per team</legend>
		<div class="rates">
			{#each [['submissions', 'Submissions per problem'], ['sampleRuns', 'Sample runs'], ['testboxQueries', 'Test box queries'], ['clarifications', 'Clarifications']] as const as [key, label] (key)}
				<span>{label}</span>
				<input
					name="{key}.count"
					inputmode="numeric"
					aria-label="{label}: how many"
					placeholder={String(inherited.rateLimits[key].count)}
					value={own.rateLimits?.[key]?.count ?? ''}
				/>
				<span class="dim">every</span>
				<input
					name="{key}.seconds"
					inputmode="numeric"
					aria-label="{label}: seconds"
					placeholder={String(inherited.rateLimits[key].seconds)}
					value={own.rateLimits?.[key]?.seconds ?? ''}
				/>
				<span class="dim">seconds</span>
			{/each}
		</div>
		<label class="field narrow-field">
			<span>Largest source file (KB)</span>
			<input
				name="sourceKb"
				inputmode="numeric"
				placeholder={String(inherited.rateLimits.sourceKb)}
				value={own.rateLimits?.sourceKb ?? ''}
			/>
		</label>
	</fieldset>

	<fieldset>
		<legend>Judges</legend>
		<div class="grid">
			<label class="field">
				<span>Judges for submissions</span>
				<input
					name="pools.judge"
					inputmode="numeric"
					placeholder={String(inherited.pools.judge)}
					value={own.pools?.judge ?? ''}
				/>
			</label>
			<label class="field">
				<span>Judges for sample runs</span>
				<input
					name="pools.box"
					inputmode="numeric"
					placeholder={String(inherited.pools.box)}
					value={own.pools?.box ?? ''}
				/>
			</label>
			<label class="field">
				<span>Submission judges kept warm</span>
				<input
					name="warm.judge"
					placeholder={warmText(inherited.warm.judge)}
					value={own.warm?.judge === undefined ? '' : warmText(own.warm.judge)}
				/>
			</label>
			<label class="field">
				<span>Sample run judges kept warm</span>
				<input
					name="warm.box"
					placeholder={warmText(inherited.warm.box)}
					value={own.warm?.box === undefined ? '' : warmText(own.warm.box)}
				/>
			</label>
			<label class="field">
				<span>Start warming, minutes before</span>
				<input
					name="warm.leadMinutes"
					inputmode="numeric"
					placeholder={String(inherited.warm.leadMinutes)}
					value={own.warm?.leadMinutes ?? ''}
				/>
			</label>
		</div>
		<p class="dim">
			Warm judges keep running while idle, from the warming time until the contest ends, so the
			first submissions don't wait for a judge to start. Write "all" to keep the whole pool warm.
			Contests without a start time start judges when work comes in.
		</p>
	</fieldset>

	<fieldset>
		<legend>Scoreboard</legend>
		<div class="grid">
			<label class="field">
				<span>Hide team names behind aliases</span>
				<select
					name="maskNames"
					value={own.maskNames === undefined ? '' : own.maskNames ? 'yes' : 'no'}
				>
					<option value="">Inherit ({yesNo(inherited.maskNames)})</option>
					<option value="yes">Yes</option>
					<option value="no">No</option>
				</select>
			</label>
			<label class="field">
				<span>Show real names when the board unfreezes</span>
				<select
					name="unmaskOnUnfreeze"
					value={own.unmaskOnUnfreeze === undefined ? '' : own.unmaskOnUnfreeze ? 'yes' : 'no'}
				>
					<option value="">Inherit ({yesNo(inherited.unmaskOnUnfreeze)})</option>
					<option value="yes">Yes</option>
					<option value="no">No</option>
				</select>
			</label>
			<label class="field">
				<span>Show unofficial teams on the public board</span>
				<select
					name="showUnofficial"
					value={own.showUnofficial === undefined ? '' : own.showUnofficial ? 'yes' : 'no'}
				>
					<option value="">Inherit ({yesNo(inherited.showUnofficial)})</option>
					<option value="yes">Yes</option>
					<option value="no">No</option>
				</select>
			</label>
			<label class="field">
				<span>Balloons for solves during the freeze</span>
				<select
					name="balloonsDuringFreeze"
					value={own.balloonsDuringFreeze === undefined
						? ''
						: own.balloonsDuringFreeze
							? 'yes'
							: 'no'}
				>
					<option value="">Inherit ({yesNo(inherited.balloonsDuringFreeze)})</option>
					<option value="yes">Yes</option>
					<option value="no">No</option>
				</select>
			</label>
			<label class="field">
				<span>Projector colours</span>
				<select name="projectorTheme" value={own.projectorTheme ?? ''}>
					<option value="">
						Inherit ({inherited.projectorTheme === 'auto'
							? 'follow the device'
							: inherited.projectorTheme})
					</option>
					<option value="auto">Follow the device</option>
					<option value="light">Light</option>
					<option value="dark">Dark</option>
				</select>
			</label>
		</div>
	</fieldset>

	<fieldset>
		<legend>Teams</legend>
		<label class="field narrow-field">
			<span>Show problem tags to teams</span>
			<select name="showTags" value={own.showTags === undefined ? '' : own.showTags ? 'yes' : 'no'}>
				<option value="">Inherit ({yesNo(inherited.showTags)})</option>
				<option value="yes">Yes</option>
				<option value="no">No</option>
			</select>
		</label>
		<p class="label">Languages</p>
		<div class="checks">
			{#each languages as l (l.id)}
				<label class="check">
					<input
						type="checkbox"
						name="lang.{l.id}"
						checked={l.enabled && !disabled.has(l.id)}
						disabled={!l.enabled}
					/>
					{l.name}
					{#if !l.enabled}<span class="dim">(off site-wide)</span>{/if}
				</label>
			{/each}
		</div>
	</fieldset>
{/if}

<style>
	.hint {
		margin-top: 0;
	}
	fieldset {
		background: var(--surface);
		border: var(--outline);
		border-radius: var(--radius);
		padding: 0.75rem 1rem 0.25rem;
		margin: 0 0 1rem;
	}
	legend {
		font-weight: 700;
		padding: 0 0.35rem;
	}
	.grid {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(13rem, 1fr));
		gap: 0 1rem;
	}
	.small {
		font-size: 0.875rem;
		margin-top: 0;
	}
	.check {
		display: inline-flex;
		align-items: center;
		gap: 0.4rem;
		margin: 0 1rem 0.6rem 0;
	}
	.checks {
		display: flex;
		flex-wrap: wrap;
		margin-bottom: 0.5rem;
	}
	.rates {
		display: grid;
		grid-template-columns: auto 5rem auto 5rem auto;
		gap: 0.5rem 0.6rem;
		align-items: center;
		margin-bottom: 1rem;
	}
	.narrow-field {
		max-width: 16rem;
	}
	.label {
		font-weight: 600;
		margin-bottom: 0.4rem;
	}
</style>
