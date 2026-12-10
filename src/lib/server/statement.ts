/**
 * Problem statements: Markdown with KaTeX math, rendered on the server.
 *
 * Anyone who can edit a problem writes its statement, and that includes staff of other contests,
 * so the output must be safe to show to site admins. Raw HTML is escaped, links keep to http,
 * https, mailto and relative URLs, and images may only point at the problem's own files.
 */
import katex from 'katex';
import { Marked, type Tokens } from 'marked';
import { fileUrl } from '../problem-urls.ts';

const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

function math(tex: string, displayMode: boolean) {
	try {
		return katex.renderToString(tex, {
			displayMode,
			throwOnError: false,
			trust: false,
			strict: 'ignore',
			maxSize: 50,
			maxExpand: 1000,
			output: 'htmlAndMathml'
		});
	} catch {
		return `<code>${escapeHtml(tex)}</code>`;
	}
}

/** Display math with its lines to itself, as `$$...$$` or `\[...\]`. */
const mathBlock =
	/^[ \t]{0,3}(?:\$\$((?:[^$]|\$(?!\$))+?)\$\$|\\\[((?:[^\\]|\\(?!\]))+?)\\\])[ \t]*(?:\n|$)/;
const mathBlockLine = new RegExp(mathBlock.source, 'm');

const safeHref = (href: string) => /^(https?:|mailto:|#|\/(?!\/))/i.test(href.trim());

/**
 * Renders a statement to HTML. `fileUrl` maps a file name the statement refers to (like
 * "figure.png") to its URL, or null if the problem has no such file.
 */
export function renderStatement(md: string, fileUrl: (name: string) => string | null): string {
	const marked = new Marked({
		gfm: true,
		breaks: false,
		extensions: [
			{
				name: 'mathBlock',
				level: 'block',
				// Only display math that has its lines to itself starts a block. A `$$` mid-sentence
				// stays in its paragraph and goes to the inline rule, which renders it in display mode.
				start: (src) => mathBlockLine.exec(src)?.index,
				tokenizer(src) {
					const m = mathBlock.exec(src);
					if (m) return { type: 'mathBlock', raw: m[0], text: (m[1] ?? m[2]).trim() };
				},
				renderer: (t) => `<div class="math-block">${math(t.text, true)}</div>\n`
			},
			{
				name: 'mathInline',
				level: 'inline',
				start: (src) => src.match(/\$|\\\(/)?.index,
				tokenizer(src) {
					const m =
						/^(?:\$\$([^$]+?)\$\$|\$(?!\s)((?:\\\$|[^$\n])+?)(?<!\s)\$(?!\d)|\\\((.+?)\\\))/.exec(
							src
						);
					if (m) {
						const display = m[1] !== undefined;
						return {
							type: 'mathInline',
							raw: m[0],
							text: m[1] ?? m[2] ?? m[3],
							display
						};
					}
				},
				renderer: (t) => math(t.text, t.display)
			}
		],
		renderer: {
			html: (t: Tokens.HTML | Tokens.Tag) => escapeHtml(t.text),
			link({ href, title, tokens }: Tokens.Link) {
				const text = this.parser.parseInline(tokens);
				if (!safeHref(href)) return text;
				const t = title ? ` title="${escapeHtml(title)}"` : '';
				const ext = /^https?:/i.test(href) ? ' rel="noopener nofollow" target="_blank"' : '';
				return `<a href="${escapeHtml(href)}"${t}${ext}>${text}</a>`;
			},
			image({ href, title, text }: Tokens.Image) {
				const url = fileUrl(href.trim().replace(/^\.\//, ''));
				if (!url) return `<span class="missing-image">[Missing image: ${escapeHtml(href)}]</span>`;
				const t = title ? ` title="${escapeHtml(title)}"` : '';
				return `<img src="${escapeHtml(url)}" alt="${escapeHtml(text)}"${t} loading="lazy">`;
			}
		}
	});
	return marked.parse(md, { async: false }) as string;
}

/**
 * A rough conversion of a Kattis LaTeX statement to Markdown, for package import. It handles the
 * common commands and leaves math alone. Anything it doesn't know stays as it was, for an editor
 * to tidy up.
 */
export function latexToMarkdown(tex: string): string {
	let s = tex.replace(/\r\n/g, '\n');
	s = s.replace(/(^|[^\\])%.*$/gm, '$1');
	s = s.replace(/\\problemname\{([^}]*)\}/g, '');
	s = s.replace(/\\(?:sub)*section\*?\{([^}]*)\}/g, (m, t) =>
		m.startsWith('\\subsection') ? `### ${t}` : `## ${t}`
	);
	s = s.replace(/\\(?:textbf|bf)\{([^}]*)\}/g, '**$1**');
	s = s.replace(/\\(?:emph|textit|it)\{([^}]*)\}/g, '*$1*');
	s = s.replace(/\\texttt\{([^}]*)\}/g, '`$1`');
	s = s.replace(/\\url\{([^}]*)\}/g, '<$1>');
	s = s.replace(/\\href\{([^}]*)\}\{([^}]*)\}/g, '[$2]($1)');
	s = s.replace(
		/\\illustration\{[^}]*\}\{([^}]*)\}\{[^}]*\}/g,
		(_, f) => `![](${/\.\w+$/.test(f) ? f : f + '.png'})`
	);
	s = s.replace(
		/\\includegraphics(?:\[[^\]]*\])?\{([^}]*)\}/g,
		(_, f) => `![](${/\.\w+$/.test(f) ? f : f + '.png'})`
	);
	s = s.replace(/\\begin\{(?:itemize|enumerate)\}|\\end\{(?:itemize|enumerate)\}/g, '');
	s = s.replace(/^\s*\\item\s*/gm, '- ');
	s = s.replace(/\\begin\{(?:center|figure)\}(?:\[[^\]]*\])?|\\end\{(?:center|figure)\}/g, '');
	s = s.replace(/\\begin\{displaymath\}([\s\S]*?)\\end\{displaymath\}/g, '$$$$$1$$$$');
	s = s.replace(/\\begin\{equation\*?\}([\s\S]*?)\\end\{equation\*?\}/g, '$$$$$1$$$$');
	s = s.replace(/\\(?:noindent|medskip|bigskip|smallskip|newline)\b/g, '');
	s = s.replace(/\\\\\s*$/gm, '');
	s = s.replace(/``|''/g, '"');
	s = s.replace(/~/g, ' ');
	s = s.replace(/\n{3,}/g, '\n\n');
	return s.trim() + '\n';
}

/** Renders a version's statement with links to its own files. */
export function renderVersion(
	slug: string,
	version: number,
	md: string,
	files: { name: string }[]
): string {
	const names = new Set(files.map((f) => f.name));
	return renderStatement(md, (name) => (names.has(name) ? fileUrl(slug, version, name) : null));
}
