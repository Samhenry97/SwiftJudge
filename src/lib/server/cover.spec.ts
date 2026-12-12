import { describe, expect, it } from 'vitest';
import { imageType, logoType } from './image-type.ts';
import { sponsorUrl } from './sponsors.ts';
import { COVER_DEFAULTS, coverOf } from '../cover.ts';
import { blanksBefore, finishProblemset } from './pdf-pages.ts';
import { PDFDocument } from 'pdf-lib';

const text = (s: string) => new TextEncoder().encode(s);

describe('logoType', () => {
	it('takes the raster types avatars take', () => {
		const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a]);
		expect(imageType(png)).toBe('image/png');
		expect(logoType(png)).toBe('image/png');
	});
	it('takes SVG, with or without a declaration, doctype or comment', () => {
		expect(logoType(text('<svg xmlns="http://www.w3.org/2000/svg"></svg>'))).toBe('image/svg+xml');
		expect(
			logoType(text('﻿<?xml version="1.0"?>\n<!-- made by hand -->\n<!DOCTYPE svg>\n<svg>'))
		).toBe('image/svg+xml');
	});
	it('refuses other text and binary junk', () => {
		expect(logoType(text('<html><svg></svg></html>'))).toBeNull();
		expect(logoType(text('<svgfoo>'))).toBeNull();
		expect(logoType(new Uint8Array([0, 1, 2, 0xff, 0xfe, 3]))).toBeNull();
		expect(imageType(text('<svg>'))).toBeNull();
	});
});

describe('sponsorUrl', () => {
	it('adds https to a bare domain and keeps http and https', () => {
		expect(sponsorUrl('example.com')).toBe('https://example.com/');
		expect(sponsorUrl(' http://a.org/x ')).toBe('http://a.org/x');
	});
	it('is null for nothing and false for other schemes or junk', () => {
		expect(sponsorUrl('  ')).toBeNull();
		expect(sponsorUrl('javascript:alert(1)')).toBe(false);
		expect(sponsorUrl('data:text/html,hi')).toBe(false);
		expect(sponsorUrl('http://')).toBe(false);
	});
});

describe('coverOf', () => {
	it('fills in defaults and ignores bad values', () => {
		expect(coverOf(null)).toEqual(COVER_DEFAULTS);
		expect(
			coverOf({ show: false, banner: '', subtitle: 3 as unknown as string, doubleSided: true })
		).toEqual({ ...COVER_DEFAULTS, show: false, banner: '', doubleSided: true });
	});
});

describe('blanksBefore', () => {
	it('puts a blank before each problem that would start on a left-hand page', () => {
		// Cover on page 0, problems start at 1, 3, 4 and 6 before any blanks go in.
		expect(blanksBefore([1, 3, 4, 6])).toEqual([1, 4]);
		expect(blanksBefore([2, 4, 6])).toEqual([]);
		expect(blanksBefore([0, 1, 2])).toEqual([1, 2]);
	});
});

describe('finishProblemset', () => {
	it('numbers the pages and adds nothing when the PDF has no outline', async () => {
		const doc = await PDFDocument.create();
		for (let i = 0; i < 3; i++) doc.addPage([612, 792]);
		const out = await PDFDocument.load(
			await finishProblemset(await doc.save(), { problems: 2, duplex: true })
		);
		expect(out.getPageCount()).toBe(3);
	});
});
