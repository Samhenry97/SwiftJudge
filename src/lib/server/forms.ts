/** Reading form fields. */
import { MAX_SOURCE_KB } from '../settings.ts';

export const field = (form: FormData, key: string, max = 1000) => {
	const v = form.get(key);
	return typeof v === 'string' ? v.slice(0, max) : '';
};

/**
 * A source file from a form. Cut one character past the largest limit any contest can set, so an
 * oversized file still fails the size check and is never cut silently.
 */
export const sourceField = (form: FormData) => field(form, 'source', MAX_SOURCE_KB * 1024 + 1);
