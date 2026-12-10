import { describe, expect, it } from 'vitest';
import { latexToMarkdown, renderStatement } from './statement.ts';

const files = (name: string) => (name === 'fig.png' ? '/f/fig.png' : null);

describe('renderStatement', () => {
	it('renders inline and block math', () => {
		const html = renderStatement('Let $n \\le 10^5$.\n\n$$\\sum_i a_i$$\n', files);
		expect(html).toContain('katex');
		expect(html).toContain('katex-display');
		expect(html).not.toContain('$');
	});

	it('keeps display math mid-sentence inside its paragraph', () => {
		const html = renderStatement('Find $$\\sum_i a_i$$ for every query, then stop.\n', files);
		expect(html.match(/<p>/g)).toHaveLength(1);
		expect(html).toContain('katex-display');
		expect(html).toMatch(/for every query, then stop\.<\/p>/);
	});

	it('renders display math on its own lines inside a paragraph', () => {
		const html = renderStatement('The answer is\n$$\n\\sum_i a_i\n$$\nmodulo $p$.\n', files);
		expect(html).toContain('<div class="math-block">');
		expect(html).toContain('modulo');
		expect(html).not.toContain('$');
	});

	it('does not join two display blocks across text', () => {
		const html = renderStatement('$$a$$ and\n\n$$b$$\n', files);
		expect(html.match(/katex-display/g)).toHaveLength(2);
		expect(html).toContain('and');
	});

	it('renders \\[ \\] display math', () => {
		expect(renderStatement('\\[\n\\frac{a}{b}\n\\]\n', files)).toContain('math-block');
		expect(renderStatement('Use a\\[1\\] and a\\[2\\].\n', files)).toContain('a[1] and a[2]');
	});

	it('leaves prices alone', () => {
		expect(renderStatement('It costs $5 and $6.', files)).toContain('$5 and $6');
	});

	it('escapes raw HTML', () => {
		const html = renderStatement(
			'<script>alert(1)</script>\n\nhi <img src=x onerror=alert(1)>',
			files
		);
		expect(html).not.toMatch(/<script|<img src=x/);
	});

	it('drops unsafe links and unknown images', () => {
		const html = renderStatement(
			'[x](javascript:alert(1)) ![a](fig.png) ![b](http://evil/x.png)',
			files
		);
		expect(html).not.toContain('javascript:');
		expect(html).toContain('src="/f/fig.png"');
		expect(html).not.toContain('src="http://evil');
	});
});

describe('latexToMarkdown', () => {
	it('converts common commands', () => {
		const md = latexToMarkdown(
			'\\problemname{X}\n\\section*{Input}\nRead \\textbf{one} line, $1 \\le n$.\n\\begin{itemize}\n\\item a\n\\end{itemize}'
		);
		expect(md).toContain('## Input');
		expect(md).toContain('**one**');
		expect(md).toContain('$1 \\le n$');
		expect(md).toContain('- a');
	});
});
