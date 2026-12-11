/**
 * CodeMirror 6 for the code editor (PLAN.md section 20). Loaded on demand by CodeEditor.svelte,
 * so pages without an editor don't download it. Colours come from the site's tokens, so the
 * editor follows light and dark mode.
 */
import { basicSetup } from 'codemirror';
import { Compartment, EditorState } from '@codemirror/state';
import { EditorView, keymap } from '@codemirror/view';
import { indentWithTab } from '@codemirror/commands';
import {
	HighlightStyle,
	StreamLanguage,
	syntaxHighlighting,
	type LanguageSupport
} from '@codemirror/language';
import { cpp } from '@codemirror/lang-cpp';
import { java } from '@codemirror/lang-java';
import { python } from '@codemirror/lang-python';
import { csharp, kotlin } from '@codemirror/legacy-modes/mode/clike';
import { ruby } from '@codemirror/legacy-modes/mode/ruby';
import { vb } from '@codemirror/legacy-modes/mode/vb';
import { tags as t } from '@lezer/highlight';

/** Editor modes from the languages table's editor_mode column. */
function languageFor(mode: string): LanguageSupport | StreamLanguage<unknown> | [] {
	switch (mode) {
		case 'c':
		case 'cpp':
			return cpp();
		case 'java':
			return java();
		case 'python':
			return python();
		case 'csharp':
			return StreamLanguage.define(csharp);
		case 'kotlin':
			return StreamLanguage.define(kotlin);
		case 'ruby':
			return StreamLanguage.define(ruby);
		case 'vb':
			return StreamLanguage.define(vb);
		default:
			return [];
	}
}

const highlight = HighlightStyle.define([
	{ tag: [t.keyword, t.controlKeyword, t.modifier, t.operatorKeyword], color: 'var(--berry)' },
	{ tag: [t.string, t.special(t.string), t.character], color: 'var(--accent)' },
	{ tag: [t.number, t.bool, t.null, t.atom], color: 'var(--orange)' },
	{
		tag: [t.comment, t.lineComment, t.blockComment],
		color: 'var(--text-dim)',
		fontStyle: 'italic'
	},
	{ tag: [t.typeName, t.className, t.namespace], color: 'var(--sky)' },
	{ tag: [t.function(t.variableName), t.function(t.propertyName)], color: 'var(--coral)' },
	{ tag: [t.meta, t.processingInstruction], color: 'var(--sun)' }
]);

const theme = EditorView.theme({
	'&': {
		backgroundColor: 'var(--surface)',
		color: 'var(--text)',
		fontSize: '0.85rem',
		height: '100%'
	},
	'.cm-content': { fontFamily: 'var(--font-mono)', caretColor: 'var(--text)' },
	'.cm-scroller': { fontFamily: 'var(--font-mono)', lineHeight: '1.5' },
	'.cm-gutters': {
		backgroundColor: 'var(--surface-sunk)',
		color: 'var(--text-dim)',
		borderRight: '1px solid var(--line)'
	},
	'.cm-activeLine': { backgroundColor: 'color-mix(in srgb, var(--sky) 8%, transparent)' },
	'.cm-activeLineGutter': { backgroundColor: 'color-mix(in srgb, var(--sky) 14%, transparent)' },
	'&.cm-focused .cm-cursor': { borderLeftColor: 'var(--text)' },
	'&.cm-focused .cm-selectionBackground, .cm-selectionBackground, ::selection': {
		backgroundColor: 'color-mix(in srgb, var(--sky) 30%, transparent) !important'
	},
	'&.cm-focused': { outline: 'none' }
});

export type Editor = {
	setMode: (mode: string) => void;
	setDoc: (doc: string) => void;
	destroy: () => void;
};

export function createEditor(
	parent: HTMLElement,
	o: { doc: string; mode: string; label: string; onChange: (doc: string) => void }
): Editor {
	const lang = new Compartment();
	const view = new EditorView({
		parent,
		state: EditorState.create({
			doc: o.doc,
			extensions: [
				basicSetup,
				keymap.of([indentWithTab]),
				lang.of(languageFor(o.mode)),
				syntaxHighlighting(highlight),
				theme,
				EditorView.contentAttributes.of({ 'aria-label': o.label }),
				EditorView.updateListener.of((u) => {
					if (u.docChanged) o.onChange(u.state.doc.toString());
				})
			]
		})
	});
	return {
		setMode: (mode) => view.dispatch({ effects: lang.reconfigure(languageFor(mode)) }),
		setDoc: (doc) => {
			if (doc !== view.state.doc.toString()) {
				view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: doc } });
			}
		},
		destroy: () => view.destroy()
	};
}
