/** Image types from a file's first bytes. Never trust the name or the browser's label. */

export function imageType(b: Uint8Array): string | null {
	if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'image/png';
	if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
	if (b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x38) return 'image/gif';
	const ascii = (from: number, to: number) => String.fromCharCode(...b.subarray(from, to));
	if (b.length > 12 && ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return 'image/webp';
	return null;
}

/**
 * Like `imageType`, but also takes SVG, which sponsor logos often come as. An SVG is text that
 * opens with an `<svg` tag, maybe after an XML declaration, a doctype or comments.
 */
export function logoType(b: Uint8Array): string | null {
	const raster = imageType(b);
	if (raster) return raster;
	let head: string;
	try {
		head = new TextDecoder('utf-8', { fatal: true }).decode(b.subarray(0, 4096));
	} catch {
		// A cut in the middle of a character at the 4 KB mark is fine. Anything else isn't text.
		head = new TextDecoder().decode(b.subarray(0, 4096));
		if (head.slice(0, -1).includes('�')) return null;
	}
	const rest = head
		.replace(/^﻿/, '')
		.replace(/^\s*(<\?xml[^>]*\?>\s*)?/, '')
		.replace(/^(<!--[\s\S]*?-->\s*|<!DOCTYPE[^>]*>\s*)*/i, '');
	return /^<svg[\s>]/i.test(rest) ? 'image/svg+xml' : null;
}
