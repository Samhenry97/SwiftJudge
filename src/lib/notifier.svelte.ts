/**
 * Shows contest notifications (PLAN.md section 8.1): toasts on every contest page, a browser
 * notification when the tab isn't in front, an optional sound, and a count in the tab title.
 * What to notify about comes from `notes.ts`, which compares feed messages.
 */
import { getContext, setContext } from 'svelte';
import type { FeedMessage } from './board.ts';
import type { ClockState } from './clock.ts';
import {
	clockNotes,
	diffFeed,
	mergeSnapshot,
	snapshotOf,
	type Note,
	type NoteContext,
	type Snapshot
} from './notes.ts';

const KEY = Symbol('notifier');
const PREFS_KEY = 'sj:notify';
/** Toasts that aren't sticky go after this long. */
const FADE_MS = 8000;
/** At most this many toasts at once. The oldest go first. */
const MAX_TOASTS = 5;

export type Permission = NotificationPermission | 'unsupported';

type Prefs = {
	/** Browser notifications, once the browser allows them. On unless turned off. */
	browser: boolean;
	sound: boolean;
	/** Closed the "turn on notifications" prompt without answering. */
	promptClosed: boolean;
};

export type Toast = Note & { id: number };

export const setNotifier = (n: Notifier | null) => setContext(KEY, n);
export const getNotifier = () => getContext<Notifier | null>(KEY);

/** Whether this browser can show notifications at all. iPhones only can from the home screen. */
function permissionNow(): Permission {
	if (typeof Notification === 'undefined') return 'unsupported';
	return Notification.permission;
}

export class Notifier {
	toasts = $state<Toast[]>([]);
	prefs = $state<Prefs>({ browser: true, sound: false, promptClosed: false });
	permission = $state<Permission>('unsupported');
	#snap: Snapshot | null = null;
	#nextId = 1;
	#unseen = 0;
	#title: string | null = null;
	#audio: AudioContext | null = null;

	/**
	 * `key` names what this browser last showed for one contest and viewer. `clockMarks` turns on
	 * notes about the contest clock, which only teams get.
	 */
	constructor(
		private key: string,
		private ctx: NoteContext,
		private clockMarks: boolean
	) {}

	/** Reads saved settings and the last snapshot. Call once mounted. Returns the cleanup. */
	start() {
		this.permission = permissionNow();
		try {
			const saved = JSON.parse(localStorage.getItem(PREFS_KEY) ?? 'null') as Partial<Prefs> | null;
			if (saved) this.prefs = { ...this.prefs, ...saved };
			this.#snap = JSON.parse(localStorage.getItem(this.key) ?? 'null') as Snapshot | null;
		} catch {
			this.#snap = null;
		}
		const back = () => {
			if (document.visibilityState !== 'visible') return;
			this.#unseen = 0;
			if (this.#title !== null) document.title = this.#title;
			this.#title = null;
			this.permission = permissionNow();
		};
		// Sound needs a click first. Any click on the page will do.
		const unlock = () => this.#unlockAudio();
		document.addEventListener('visibilitychange', back);
		addEventListener('focus', back);
		addEventListener('pointerdown', unlock);
		addEventListener('keydown', unlock);
		return () => {
			document.removeEventListener('visibilitychange', back);
			removeEventListener('focus', back);
			removeEventListener('pointerdown', unlock);
			removeEventListener('keydown', unlock);
		};
	}

	/**
	 * A feed message arrived, or the page loaded with one. The first one this browser ever sees
	 * for the contest only sets the baseline, so opening a contest doesn't replay its history.
	 */
	feed(msg: FeedMessage, clock: ClockState | null, extensionMs: number) {
		if (!this.#snap) {
			const marks =
				this.clockMarks && clock ? clockNotes(clock, extensionMs, [], this.ctx).marks : [];
			this.#save(snapshotOf(msg, marks));
			return;
		}
		const notes = diffFeed(this.#snap, msg, this.ctx);
		this.#save(mergeSnapshot(this.#snap, snapshotOf(msg, this.#snap.clock)));
		for (const n of notes) this.show(n);
	}

	/** The clock ticked. Teams hear about pauses, the freeze and time running out. */
	tick(clock: ClockState, extensionMs: number) {
		if (!this.clockMarks || !this.#snap) return;
		const { notes, marks } = clockNotes(clock, extensionMs, this.#snap.clock, this.ctx);
		if (!notes.length && marks.length === this.#snap.clock.length) return;
		this.#save({ ...this.#snap, clock: marks });
		for (const n of notes) this.show(n);
	}

	#save(snap: Snapshot) {
		this.#snap = snap;
		try {
			localStorage.setItem(this.key, JSON.stringify(snap));
		} catch {
			// Storage full or off. Notifications still work until the page reloads.
		}
	}

	show(note: Note) {
		if (this.toasts.some((t) => t.key === note.key)) return;
		const toast = { ...note, id: this.#nextId++ };
		this.toasts = [...this.toasts, toast].slice(-MAX_TOASTS);
		if (!note.sticky) setTimeout(() => this.dismiss(toast.id), FADE_MS);
		const away = document.visibilityState !== 'visible' || !document.hasFocus();
		if (away) {
			this.#unseen++;
			this.#title ??= document.title;
			document.title = `(${this.#unseen}) ${note.title}`;
			this.#system(note);
		}
		if (this.prefs.sound) this.#beep(note.tone === 'good');
	}

	dismiss(id: number) {
		this.toasts = this.toasts.filter((t) => t.id !== id);
	}

	/**
	 * A browser notification, through the service worker (src/service-worker.ts), which skips it
	 * when another of the site's tabs is in front and shows each event once however many tabs
	 * are open. Chrome on Android can only show them that way.
	 */
	async #system(note: Note) {
		if (!this.prefs.browser || permissionNow() !== 'granted') return;
		const url = new URL(note.href ?? location.pathname, location.href).href;
		const options: NotificationOptions = {
			body: note.body,
			tag: note.key,
			icon: '/favicon.svg',
			data: { url }
		};
		try {
			const reg = await navigator.serviceWorker?.getRegistration();
			if (reg?.active) {
				reg.active.postMessage({ type: 'note', title: note.title, options });
				return;
			}
			if (reg) {
				await reg.showNotification(note.title, options);
				return;
			}
		} catch {
			// Fall through to a plain notification.
		}
		try {
			const n = new Notification(note.title, options);
			n.onclick = () => {
				focus();
				if (note.href) location.assign(note.href);
				n.close();
			};
		} catch {
			// Some browsers only show them from a service worker. The toast is still there.
		}
	}

	/** Asks the browser for permission. Only call from a click. */
	async enable() {
		if (permissionNow() === 'unsupported') return;
		this.setPrefs({ browser: true });
		this.permission = await Notification.requestPermission();
		this.#unlockAudio();
	}

	setPrefs(p: Partial<Prefs>) {
		this.prefs = { ...this.prefs, ...p };
		if (p.sound) this.#unlockAudio();
		try {
			localStorage.setItem(PREFS_KEY, JSON.stringify(this.prefs));
		} catch {
			// Kept for this page only.
		}
	}

	/** Browsers only let a page play sound after a click, so the audio starts from one. */
	#unlockAudio() {
		if (!this.prefs.sound || this.#audio) return;
		try {
			this.#audio = new AudioContext();
		} catch {
			this.#audio = null;
		}
	}

	/** Two short notes, rising for good news. */
	#beep(good: boolean) {
		const ctx = this.#audio;
		if (!ctx) return;
		void ctx.resume();
		const t = ctx.currentTime;
		const notes = good ? [660, 880] : [520, 440];
		notes.forEach((f, i) => {
			const osc = ctx.createOscillator();
			const gain = ctx.createGain();
			osc.type = 'sine';
			osc.frequency.value = f;
			const at = t + i * 0.13;
			gain.gain.setValueAtTime(0.0001, at);
			gain.gain.exponentialRampToValueAtTime(0.15, at + 0.01);
			gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.12);
			osc.connect(gain).connect(ctx.destination);
			osc.start(at);
			osc.stop(at + 0.13);
		});
	}
}
