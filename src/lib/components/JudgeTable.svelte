<script lang="ts">
	import { enhance } from '$app/forms';
	import { formatSince } from '#lib/format.ts';
	import { judgeName } from '#lib/judges.ts';

	let {
		judges,
		now,
		practice = false
	}: {
		judges: {
			slot: string;
			lane: 'judge' | 'box';
			index: number;
			idle: boolean;
			since: number | null;
			size: string | null;
		}[];
		now: number;
		practice?: boolean;
	} = $props();
</script>

<div class="table-wrap">
	<table class="table">
		<thead>
			<tr><th>Judge</th><th>State</th><th>Running for</th><th>Size</th><th></th></tr>
		</thead>
		<tbody>
			{#each judges as j (j.slot)}
				<tr>
					<td>{judgeName(j, practice)}</td>
					<td>
						{#if j.idle}<span class="dim">Idle</span>{:else}<strong>Busy</strong>{/if}
					</td>
					<td class="num">{j.since ? formatSince(j.since, now) : ''}</td>
					<td>{j.size ?? 'Starting'}</td>
					<td>
						<form
							method="POST"
							action="?/stop"
							use:enhance={({ cancel }) => {
								if (!j.idle && !confirm('This judge is busy. Its job goes back on the queue.'))
									cancel();
							}}
						>
							<input type="hidden" name="slot" value={j.slot} />
							<button class="btn small danger">Stop</button>
						</form>
					</td>
				</tr>
			{/each}
		</tbody>
	</table>
</div>
