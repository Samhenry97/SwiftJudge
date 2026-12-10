<script lang="ts">
	import { page } from '$app/state';
</script>

<svelte:head><title>{page.status} · SwiftJudge</title></svelte:head>

<div class="wrap narrow">
	<h1>{page.status === 404 ? 'Not found' : 'Something went wrong'}</h1>
	<p>{page.error?.message ?? 'Try again in a moment.'}</p>
	<a class="btn" href="/">Back to contests</a>
</div>
