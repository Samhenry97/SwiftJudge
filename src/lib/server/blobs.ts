/**
 * Content-addressed files in R2: test inputs and answers, checkers, interactors and statement
 * images. Each file is stored once under `blobs/<sha256 hex>`, however many problem versions use
 * it, so copying a version copies rows, not data. The judge caches by the same hash.
 *
 * Blobs are never deleted automatically (PLAN.md section 15).
 */
import { env } from 'cloudflare:workers';
import { sha256Hex } from './ids.ts';
import { blobKey } from './blob-key.ts';

export { blobKey };

const HASH = /^[0-9a-f]{64}$/;
export const isBlobHash = (h: string) => HASH.test(h);

/** Stores bytes and returns their hash. Skips the write if R2 already has them. */
export async function putBlob(
	data: Uint8Array<ArrayBuffer> | string,
	contentType = 'application/octet-stream'
): Promise<{ hash: string; size: number }> {
	const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : data;
	const hash = await sha256Hex(bytes);
	const key = blobKey(hash);
	if (!(await env.FILES.head(key))) {
		await env.FILES.put(key, bytes, { httpMetadata: { contentType } });
	}
	return { hash, size: bytes.byteLength };
}

export async function getBlob(hash: string): Promise<R2ObjectBody | null> {
	if (!isBlobHash(hash)) return null;
	return env.FILES.get(blobKey(hash));
}

export async function getBlobText(hash: string): Promise<string | null> {
	const o = await getBlob(hash);
	return o ? o.text() : null;
}

/** How much of a source file pages show. The rest is a download away. */
export const SOURCE_PREVIEW_BYTES = 256 * 1024;

/**
 * The start of a text blob, for pages that show a source, and its full size. `cut` is set when
 * the text stops short of the end.
 */
export async function getBlobPreview(
	hash: string,
	max = SOURCE_PREVIEW_BYTES
): Promise<{ text: string; size: number; cut: boolean } | null> {
	if (!isBlobHash(hash)) return null;
	const o = await env.FILES.get(blobKey(hash), { range: { offset: 0, length: max } });
	if (!o) return null;
	const cut = o.size > max;
	let text = await o.text();
	// The cut can land inside a character.
	if (cut) text = text.replace(/�+$/, '');
	return { text, size: o.size, cut };
}
