/**
 * Finishing a printed problemset with pdf-lib. Chrome ignores "start on a right-hand page" when
 * it prints, so for double-sided printing we find where each problem starts from the PDF's
 * outline (one top-level entry per problem title) and add a blank page before any problem that
 * would land on the back of a sheet. Then we number the pages, so the numbers count the blanks.
 */
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFRef, rgb, StandardFonts } from 'pdf-lib';

/**
 * Given each problem's first page (0-based, in order), the pages to put a blank before, so
 * every problem starts on an odd page number (an even index) once the blanks are in.
 */
export function blanksBefore(starts: number[]): number[] {
	const out: number[] = [];
	for (const s of starts) {
		if ((s + out.length) % 2 === 1) out.push(s);
	}
	return out;
}

/** The first page of each top-level outline entry, 0-based, in order. */
function topLevelPages(doc: PDFDocument): number[] {
	const outlines = doc.catalog.lookup(PDFName.of('Outlines'));
	if (!(outlines instanceof PDFDict)) return [];
	const pages = doc.getPages().map((p) => p.ref.toString());
	const out: number[] = [];
	let item = outlines.get(PDFName.of('First'));
	for (let guard = 0; item instanceof PDFRef && guard < 10_000; guard++) {
		const d = doc.context.lookup(item);
		if (!(d instanceof PDFDict)) break;
		let dest = d.lookup(PDFName.of('Dest'));
		if (!dest) {
			const action = d.lookup(PDFName.of('A'));
			if (action instanceof PDFDict) dest = action.lookup(PDFName.of('D'));
		}
		const target = dest instanceof PDFArray ? dest.get(0) : null;
		out.push(target ? pages.indexOf(target.toString()) : -1);
		item = d.get(PDFName.of('Next'));
	}
	return out;
}

const PT = 72;

/**
 * Adds blank pages for double-sided printing and stamps page numbers bottom right, where the
 * footer Chrome prints keeps the contest name bottom left. `problems` is how many problems the
 * PDF has: they're the last that many top-level outline entries, after the cover.
 */
export async function finishProblemset(
	bytes: Uint8Array,
	o: { problems: number; duplex: boolean }
): Promise<Uint8Array> {
	const doc = await PDFDocument.load(bytes);
	const font = await doc.embedFont(StandardFonts.Helvetica);
	if (o.duplex) {
		const tops = topLevelPages(doc);
		const starts = tops.length >= o.problems ? tops.slice(tops.length - o.problems) : [];
		// Without a usable outline, print as is rather than guess.
		if (starts.length && starts.every((s, i) => s >= 0 && (i === 0 || s >= starts[i - 1]))) {
			const note = 'This page is intentionally blank.';
			const blanks = blanksBefore(starts);
			blanks.forEach((at, k) => {
				const { width, height } = doc.getPage(0).getSize();
				const page = doc.insertPage(at + k, [width, height]);
				const size = 10;
				page.drawText(note, {
					x: (width - font.widthOfTextAtSize(note, size)) / 2,
					y: height / 2,
					size,
					font,
					color: rgb(0.29, 0.37, 0.39)
				});
			});
		}
	}
	const size = 6;
	doc.getPages().forEach((page, i) => {
		const { width } = page.getSize();
		const label = String(i + 1);
		page.drawText(label, {
			x: width - 0.6 * PT - font.widthOfTextAtSize(label, size),
			y: 0.23 * PT,
			size,
			font,
			color: rgb(0.333, 0.333, 0.333)
		});
	});
	return doc.save();
}
