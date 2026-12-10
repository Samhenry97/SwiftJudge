// See https://svelte.dev/docs/kit/types#app.d.ts
import type { Db } from '#lib/server/db/index.ts';
import type { Viewer } from '#lib/server/session.ts';

declare global {
	namespace App {
		interface Locals {
			db: Db;
			/** Who's signed in, from the session cookie. Null when nobody is. */
			viewer: Viewer | null;
		}
	}
}

export {};
