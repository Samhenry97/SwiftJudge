/// <reference types="@sveltejs/kit" />
/// <reference no-default-lib="true"/>
/// <reference lib="esnext" />
/// <reference lib="webworker" />

/**
 * Shows contest notifications (PLAN.md section 8.1). SvelteKit registers it on every page.
 *
 * It has no fetch handler and caches nothing on purpose: during a contest a stale page or build
 * is worse than no notification, so every request goes to the network as if it weren't here.
 *
 * Pages post `{ type: 'note', title, options }` when something happens while they aren't in
 * front. This shows it unless a tab on the same contest is focused, and the tag (one per event)
 * means several open tabs still show it once. Clicking one goes to the tab that's open on the
 * contest, or opens a new one.
 */
const sw = self as unknown as ServiceWorkerGlobalScope;

type NoteMessage = { type: 'note'; title: string; options: NotificationOptions };

/** Tags shown lately, so two tabs posting the same event at once show it once. */
const recent = new Map<string, number>();
const RECENT_MS = 60_000;

sw.addEventListener('install', () => {
	void sw.skipWaiting();
});

sw.addEventListener('activate', (event) => {
	event.waitUntil(sw.clients.claim());
});

sw.addEventListener('message', (event) => {
	const data = event.data as NoteMessage | null;
	if (data?.type !== 'note' || typeof data.title !== 'string') return;
	event.waitUntil(show(data));
});

async function show({ title, options }: NoteMessage) {
	const now = Date.now();
	for (const [tag, at] of recent) if (now - at > RECENT_MS) recent.delete(tag);
	const tag = options.tag ?? '';
	if (tag && recent.has(tag)) return;
	if (tag) recent.set(tag, now);
	const url = (options.data as { url?: string } | undefined)?.url;
	const contest = url ? contestOf(new URL(url).pathname) : null;
	const windows = await sw.clients.matchAll({ type: 'window', includeUncontrolled: true });
	if (contest && windows.some((w) => w.focused && contestOf(new URL(w.url).pathname) === contest)) {
		return;
	}
	await sw.registration.showNotification(title, options);
}

/** The contest a page belongs to, like `/c/spring`. */
const contestOf = (path: string) => /^\/c\/[^/]+/.exec(path)?.[0] ?? null;

sw.addEventListener('notificationclick', (event) => {
	event.notification.close();
	const url = (event.notification.data as { url?: string } | null)?.url;
	event.waitUntil(open(url ?? sw.registration.scope));
});

async function open(url: string) {
	const target = new URL(url, sw.registration.scope);
	if (target.origin !== sw.location.origin) return;
	const windows = await sw.clients.matchAll({ type: 'window', includeUncontrolled: true });
	// The tab already on that page, else one in the same contest, which moves there without a
	// reload (the contest layout listens for `go`), else a new tab.
	const contest = contestOf(target.pathname);
	const same = windows.find((w) => new URL(w.url).pathname === target.pathname);
	if (same) {
		await same.focus();
		return;
	}
	const inContest = contest
		? windows.find((w) => contestOf(new URL(w.url).pathname) === contest)
		: undefined;
	if (inContest) {
		const w = await inContest.focus();
		w.postMessage({ type: 'go', url: target.pathname + target.search });
		return;
	}
	await sw.clients.openWindow(target.href);
}
