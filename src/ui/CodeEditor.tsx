import { useCodeAccess, ManagedValue } from './CodeAccess';
import React, { useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef } from 'react';
import { basicSetup, EditorView, minimalSetup } from 'codemirror';
import type { MutableRefObject } from 'react';
import { LanguageSupport } from '@codemirror/language';
import { assert } from '../../shared/core/assert';
import { Annotation, EditorState, Prec, StateEffect, StateField, Transaction, type Extension } from '@codemirror/state';
import { Decoration } from '@codemirror/view';
import { css } from '@codemirror/lang-css';
import { javascript } from '@codemirror/lang-javascript';
import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import { html } from '@codemirror/lang-html';
import { syntaxHighlighting, HighlightStyle, indentOnInput, LanguageDescription, StreamLanguage } from '@codemirror/language';
import { search } from '@codemirror/search';
import { astroHighlight } from './astroHighlight';
import { codeIndentExtensions } from './codeEditorIndent';
import { codeSourceOffset, codeViewOffset, codeViewPlace, editCodeView, openCodeView, sourceCodeView, type CodeExtent, type CodeView } from './codeIndentView';
import { codeLineClassifier } from './codeLineRoles';
import { CODE_TOKEN_RULES } from './codeHighlight';
import { codeStickyScroll } from './codeStickyScroll';
import { revealCode, revealFlash } from './codeRevealFlash';
import { tomlLanguage } from './tomlSyntax';
import { yamlLanguage } from './yamlSyntax';
import { robotsLanguage } from './robotsSyntax';
import { lineChanges } from '../lib/lineDiff';
import { commentKeys } from './codeComments/commentKeys';
import { commentSyntax } from './codeComments/commentSyntax';

// CodeMirror 6 wrapper themed to match the app. Controlled-ish: `value` in,
// `onChange(text)` out; external value changes replace the doc only when
// they differ from the editor's current text (so typing doesn't loop).
// Key the component by node id at the call site so switching nodes resets
// history and selection.
//
// `value` is always the source. What the editor holds is a view of it with
// tab indentation (codeIndentView.ts), and every offset and text crossing this
// component's props is in source terms, so no caller knows the two differ.

const externalValue = Annotation.define<boolean>();

export const appTheme = EditorView.theme(
  {
    '&': {
      backgroundColor: 'transparent',
      color: 'var(--text)',
      fontSize: '11.5px',
      height: '100%',
    },
    '.cm-scroller': {
      fontFamily: 'var(--mono)',
      lineHeight: '1.55',
    },
    '.cm-content': { caretColor: 'var(--accent)', padding: '8px 0' },
    '.cm-line': { paddingRight: '16px' }, // physical: code is forced left to right
    '.cm-cursor, .cm-dropCursor': { borderLeftColor: 'var(--accent)' }, // physical: CodeMirror draws its caret as a left border
    '&.cm-focused': { outline: 'none' },
    // The same selection as the rest of the app. CodeMirror paints its own
    // layer rather than using ::selection, so it has to be told separately or
    // code is the one place a selection looks different.
    ['&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, ' + '.cm-selectionBackground']: { backgroundColor: 'var(--selection)' },
    '.cm-content ::selection': {
      backgroundColor: 'var(--selection)',
      color: 'var(--selection-text)',
    },
    '.cm-activeLine': { backgroundColor: 'rgba(255, 255, 255, 0.03)' },
    // Find results. Every hit gets a quiet blue wash; the one you're ON gets
    // amber with an edge, so running through matches is a color changing
    // places rather than a list of identical highlights to count through.
    // In the theme (not the app stylesheet) because CodeMirror's own default
    // for these ships in a base theme, which only a theme reliably outranks.
    '.cm-searchMatch': {
      backgroundColor: 'rgba(0, 153, 255, 0.22)',
      borderRadius: '2px',
    },
    '.cm-searchMatch.cm-searchMatch-selected': {
      backgroundColor: 'rgba(255, 214, 10, 0.16)',
      // A ring rather than a heavier fill: CodeMirror also SELECTS the current
      // match, and two washes over each other came out a muddy third color.
      outline: '1px solid rgba(255, 214, 10, 0.9)',
      outlineOffset: '-1px',
    },
    '.cm-gutters': {
      // Sticky gutters must hide code that scrolls horizontally beneath them.
      backgroundColor: 'var(--bg-panel)',
      color: 'var(--text-faint)',
      border: 'none',
    },
    '.cm-activeLineGutter': {
      backgroundColor: 'transparent',
      color: 'var(--text-dim)',
    },
    '.cm-matchingBracket': {
      backgroundColor: 'rgba(0, 153, 255, 0.2)',
      outline: 'none',
    },
    '.cm-tooltip': {
      backgroundColor: '#232323',
      border: '1px solid var(--border-strong)',
      borderRadius: '6px',
    },
    '.cm-tooltip-autocomplete ul li[aria-selected]': {
      backgroundColor: 'var(--accent)',
    },
  },
  { dark: true },
);

// A code field's text starts where a field's text does, with no gutter to the left of it.
const fieldTheme = EditorView.theme({ '.cm-content': { padding: '10px 0' }, '.cm-line': { padding: '0 12px' } });

export const appHighlight = syntaxHighlighting(
  HighlightStyle.define(
    CODE_TOKEN_RULES.map(({ tag, style }) => ({ tag, ...style })),
    { themeType: 'dark' },
  ),
);

export interface CodeEditorProps {
  readonly value?: string | undefined;
  readonly language?: string | undefined;
  /** The file's path or name when a whole file is edited: files of one `language` take different comments (codeComments/commentSyntax.ts). */
  readonly filePath?: string | undefined;
  /**
   * How the source is shown. A block is the inside of a tag, dedented; a document
   * (the default) is shown from column 0; `spaces` is a format that forbids tabs,
   * shown byte for byte.
   */
  readonly indentation?: CodeEditorIndentation | undefined;
  /**
   * Pin the opening lines of the blocks around the top of the view. Each editor asks
   * for this: it reads well on CSS and scripts, and was tried and turned off for page
   * markup, where every wrapper element pins and the stack says little.
   */
  readonly stickyHeaders?: boolean | undefined;
  readonly onChange?: ((text: string, position: number) => void) | undefined;
  readonly revealLine?: number | undefined;
  /** The last line of what is revealed (a setting written over several lines); `revealLine` alone when absent. */
  readonly revealLineLast?: number | undefined;
  /** The 1-based column on `revealLine` the cursor goes to (an import's specifier); its text's start when absent. */
  readonly revealColumn?: number | undefined;
  /** A new value reveals `revealLine` again, even when the line is unchanged: a second go-to to the same declaration. */
  readonly revealSerial?: number | undefined;
  readonly activeRange?: CodeEditorRange | undefined;
  readonly componentRanges?: readonly CodeEditorComponentRange[] | undefined;
  readonly onPositionChange?: ((position: number) => void) | undefined;
  /** The text selected in the editor, in source offsets with the source it is of, or undefined when none is. */
  readonly onSelectionChange?: ((selection: CodeEditorSelection | undefined) => void) | undefined;
  readonly onOpenComponent?: ((name: string, id: string) => void) | undefined;
  /**
   * More CodeMirror extensions, read when the editor is made (as `language` is): a caller's own
   * rules about what may be typed, such as the locked delimiters of Settings' style tag block.
   */
  readonly extensions?: Extension | undefined;
  /**
   * `minimal` is a code field rather than a code window: no line numbers, no fold gutter, no
   * active-line band and no search, one uniform fill, as a short field in Settings needs. Read when the
   * editor is made. Default `full`.
   */
  readonly chrome?: 'full' | 'minimal' | undefined;
  /** Set while the editor is mounted, for a caller that replaces the whole source as an edit (Format). */
  readonly handle?: MutableRefObject<CodeEditorHandle | undefined> | undefined;
  /**
   * Shift+Option+F (Shift+Alt+F), as in VS Code. A binding of the editor, so it acts only while this editor has the
   * cursor; without it, the keys type what they type.
   */
  readonly onFormat?: (() => void) | undefined;
}

/** What a caller may ask of a mounted editor. */
export interface CodeEditorHandle {
  /**
   * Turns the source into `next` as one edit the person can undo, changing only the lines that differ, so the caret and
   * the scroll stay where they were on the lines that did not change. False when the editor already holds `next`.
   */
  readonly applyFormatted: (next: string) => boolean;
}

export type CodeEditorIndentation = CodeExtent | 'spaces';

export interface CodeEditorRange {
  readonly from: number;
  readonly to: number;
}

export interface CodeEditorSelection extends CodeEditorRange {
  readonly source: string;
}

export interface CodeEditorComponentRange extends CodeEditorRange {
  readonly id: string;
  readonly name: string;
}

interface CodeDecorations {
  readonly active: CodeEditorRange | undefined;
  readonly components: readonly CodeEditorComponentRange[];
}

const codeDecorations = StateEffect.define<CodeDecorations>();
const codeDecorationField = StateField.define({
  create: () => Decoration.none,
  update: (decorations, transaction) => {
    const changed = transaction.effects.find((effect) => effect.is(codeDecorations));
    return changed ? codeEditorDecorations(transaction.state.doc.length, changed.value) : decorations.map(transaction.changes);
  },
  provide: (field) => EditorView.decorations.from(field),
});

export default function CodeEditor(props: CodeEditorProps) {
  return useCodeAccess() ? <EditableCodeEditor {...props} /> : <ManagedValue />;
}
function EditableCodeEditor(props: CodeEditorProps) {
  const { value, language, indentation, revealLine, revealLineLast, revealColumn, revealSerial } = props;
  const hostRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<EditorView | undefined>(undefined);
  // These values change without replacing the editor, preserving history and selection.
  const latest = useRef(props);
  latest.current = props;
  // The view opened from the source, advanced by each edit made here. A value
  // that is not the source this view stands for came from outside: undo, a save,
  // a collaborator. It starts a new view, and the edit it replaces is over.
  const codeViewRef = useRef<CodeView | undefined>(undefined);
  if (codeViewRef.current?.source !== (value ?? '')) {
    codeViewRef.current = codeViewOf(value ?? '', language, indentation);
  }
  const codeView = codeViewRef.current;
  const activeRange = useShownRange(props.activeRange, codeView);
  const componentRanges = useShownRanges(props.componentRanges, codeView);
  useLayoutEffect(() => {
    const parent = hostRef.current;
    assert(parent !== null, 'CodeEditor: mounted host exists');
    assert(viewRef.current === undefined, 'CodeEditor: only one editor owns the host');
    const view = codeEditorCreate(parent, language, { latest, codeViewRef });
    viewRef.current = view;
    return () => {
      view.destroy();
      viewRef.current = undefined;
    };
  }, [language]);

  // External reloads, app undo and saved text must not echo as user edits or
  // enter local history. Only the region that differs is replaced, so an
  // outside edit merged into the file elsewhere (step 8) leaves the cursor
  // and selection where the user put them. A layout effect: it runs before
  // the browser can deliver another keystroke, so no typing lands on a
  // document the new value has already replaced.
  useLayoutEffect(() => {
    const view = viewRef.current;
    if (!view) {
      return;
    }
    const change = externalChange(view.state.doc.toString(), codeView.text);
    if (change !== undefined) {
      view.dispatch({
        changes: change,
        annotations: [externalValue.of(true), Transaction.addToHistory.of(false)],
      });
    }
  }, [codeView]);
  useCodeDecorations(viewRef, activeRange, componentRanges);
  useCodeEditorHandle(props.handle, { viewRef, codeViewRef, latest });
  useEffect(() => {
    const view = viewRef.current;
    if (!view || !revealLine) {
      return undefined;
    }
    assert(Number.isSafeInteger(revealLine), 'CodeEditor: reveal line is a safe integer');
    assert(revealColumn === undefined || Number.isSafeInteger(revealColumn), 'CodeEditor: reveal column is a safe integer');
    assert(revealLineLast === undefined || revealLineLast >= revealLine, 'CodeEditor: a revealed range ends on or after its first line');
    // Source lines to the editor's own: the view may hide opening lines (codeIndentView.ts). The line is centred, the
    // cursor put on the token and the lines banded briefly (codeRevealFlash.ts).
    // A column is counted in the source too: where the view moves the line's text (a block's shared indent left out, an
    // indent shown as tabs), the place is moved with it, so the cursor lands on the token the go-to names.
    const codeView = codeViewRef.current;
    const headLines = codeView?.headLineCount ?? 0;
    const place = revealColumn === undefined || codeView === undefined ? undefined : codeViewPlace(codeView, revealLine, revealColumn);
    const line = place?.line ?? revealLine - headLines;
    return revealCode(view, {
      line,
      lineLast: revealLineLast === undefined ? undefined : Math.max(line, revealLineLast - headLines),
      column: place?.column,
    });
  }, [revealLine, revealLineLast, revealColumn, revealSerial, language]);
  return <div ref={hostRef} className="cm-host" />;
}

/**
 * The editor's handle while it is mounted. The new source is shown through a fresh view of it and only the shown lines
 * that differ are replaced, as an ordinary edit. That edit is mapped back to source in the indentation the file was
 * opened with, so when the new source indents differently (a formatter changing 4 spaces to 2) the source the edit
 * produced is put right to `next`'s exact bytes: what is written is always the text asked for.
 */
function useCodeEditorHandle(
  handle: MutableRefObject<CodeEditorHandle | undefined> | undefined,
  refs: {
    readonly viewRef: MutableRefObject<EditorView | undefined>;
    readonly codeViewRef: MutableRefObject<CodeView | undefined>;
    readonly latest: MutableRefObject<CodeEditorProps>;
  },
): void {
  useImperativeHandle(
    handle,
    (): CodeEditorHandle => ({
      applyFormatted: (next) => {
        const view = refs.viewRef.current;
        assert(view !== undefined, 'CodeEditor: a handle is set only while the editor is mounted');
        if (refs.codeViewRef.current?.source === next) {
          return false;
        }
        const { language, indentation } = refs.latest.current;
        const changes = lineChanges(view.state.doc.toString(), codeViewOf(next, language, indentation).text);
        if (changes.length > 0) {
          view.dispatch({ changes: [...changes], userEvent: 'input.format' });
        }
        // The update listener has advanced the view and told the caller; a different indentation is put right here.
        const written = refs.codeViewRef.current?.source;
        if (written !== next) {
          refs.latest.current.onChange?.(next, codeSourceOffset(codeViewOf(next, language, indentation), view.state.selection.main.head));
        }
        return true;
      },
    }),
    [refs],
  );
}

/** The one change that turns `current` into `next`: the region between their
 * common prefix and suffix, or undefined when they are equal. */
export function externalChange(current: string, next: string): { readonly from: number; readonly to: number; readonly insert: string } | undefined {
  if (current === next) {
    return undefined;
  }
  const shorter = Math.min(current.length, next.length);
  let prefix = 0;
  while (prefix < shorter && current.charCodeAt(prefix) === next.charCodeAt(prefix)) {
    prefix++;
  }
  let suffix = 0;
  while (suffix < shorter - prefix && current.charCodeAt(current.length - 1 - suffix) === next.charCodeAt(next.length - 1 - suffix)) {
    suffix++;
  }
  const change = {
    from: prefix,
    to: current.length - suffix,
    insert: next.slice(prefix, next.length - suffix),
  };
  assert(change.from <= change.to, 'The changed region keeps its order');
  assert(current.slice(0, change.from) + change.insert + current.slice(change.to) === next, 'The change turns the document into the value');
  return change;
}

function useCodeDecorations(
  viewRef: MutableRefObject<EditorView | undefined>,
  activeRange: CodeEditorRange | undefined,
  componentRanges: readonly CodeEditorComponentRange[] | undefined,
): void {
  const initialSelectionPending = useRef(true);
  const lastRangeFrom = useRef<number | undefined>(undefined);
  useEffect(() => {
    const view = viewRef.current;
    if (!view) {
      return;
    }
    view.dispatch({
      effects: codeDecorations.of({
        active: activeRange ?? undefined,
        components: componentRanges ?? [],
      }),
    });
  }, [activeRange, componentRanges, viewRef]);
  useLayoutEffect(() => {
    const view = viewRef.current;
    const range = codeEditorRangeWithin(activeRange, view?.state.doc.length ?? 0);
    const rangeFromBefore = lastRangeFrom.current;
    lastRangeFrom.current = range?.from;
    if (!view || !range) {
      return;
    }
    // Typing resizes the active range on every key, and a click in the code selects the element around it. Scrolling to
    // the range's start then would take the person away from the line they are on whenever the element is taller than the view.
    if (range.from === rangeFromBefore || codeEditorHoldsFocus(view)) {
      initialSelectionPending.current = false;
      return;
    }
    if (!initialSelectionPending.current) {
      view.dispatch({ effects: EditorView.scrollIntoView(range.from, { y: 'nearest' }) });
      return;
    }
    initialSelectionPending.current = false;
    view.requestMeasure({
      read: (editor) => {
        const start = editor.lineBlockAt(range.from);
        const end = editor.lineBlockAt(Math.max(range.from, range.to - 1));
        return selectedCodeScrollTop(start.top, end.top + end.height, editor.scrollDOM.clientHeight);
      },
      write: (top, editor) => {
        if (top !== undefined) {
          const scrollContainer = editor.scrollDOM;
          scrollContainer.scrollTop = top;
        }
      },
    });
  }, [activeRange, viewRef]);
}

/** Whether the person is working in this editor: its text or anything it draws, such as the find panel. */
function codeEditorHoldsFocus(view: EditorView): boolean {
  return view.dom.contains(view.root.activeElement);
}

export function selectedCodeScrollTop(startTop: number, endBottom: number, viewportHeight: number): number | undefined {
  if (viewportHeight <= 0 || !Number.isFinite(viewportHeight)) {
    return undefined;
  }
  assert(Number.isFinite(startTop), 'Selected code start is finite');
  assert(Number.isFinite(endBottom), 'Selected code end is finite');
  assert(endBottom >= startTop, 'Selected code range keeps its order');
  // Center the first line only when the rest of the block still fits below it.
  const offset = endBottom - startTop <= viewportHeight / 2 ? viewportHeight / 2 : 0;
  return Math.max(0, startTop - offset);
}

/** What an editor with these props shows for `source`: other text compared with the editor's goes through it too. */
export function codeViewOf(source: string, language: string | undefined, indentation: CodeEditorIndentation | undefined): CodeView {
  if (indentation === 'spaces') {
    return sourceCodeView(source);
  }
  return openCodeView(source, { extent: indentation ?? 'document', classify: codeLineClassifier(language) });
}

function useShownRange(range: CodeEditorRange | undefined, codeView: CodeView): CodeEditorRange | undefined {
  return useMemo(() => (range === undefined ? undefined : shownRange(range, codeView)), [range, codeView]);
}

function useShownRanges(ranges: readonly CodeEditorComponentRange[] | undefined, codeView: CodeView): readonly CodeEditorComponentRange[] | undefined {
  return useMemo(() => ranges?.map((range) => ({ ...range, ...shownRange(range, codeView) })), [ranges, codeView]);
}

function shownRange(range: CodeEditorRange, codeView: CodeView): CodeEditorRange {
  const shown = { from: codeViewOffset(codeView, range.from), to: codeViewOffset(codeView, range.to) };
  assert(shown.from <= shown.to, 'shownRange: the shown range keeps its order');
  return shown;
}

interface CodeEditorRefs {
  readonly latest: MutableRefObject<CodeEditorProps>;
  readonly codeViewRef: MutableRefObject<CodeView | undefined>;
}

function codeEditorCreate(parent: HTMLDivElement, language: string | undefined, refs: CodeEditorRefs): EditorView {
  const { latest, codeViewRef } = refs;
  const opened = codeViewRef.current;
  assert(opened !== undefined, 'codeEditorCreate: the code view opens before the editor');
  const view = new EditorView({
    parent,
    state: EditorState.create({
      doc: opened.text,
      extensions: [
        latest.current.chrome === 'minimal' ? [minimalSetup, indentOnInput(), fieldTheme] : basicSetup,
        codeIndentExtensions(latest.current.indentation === 'spaces' ? 'spaces' : 'tabs'),
        // Search stays above the document so it cannot cover the final match.
        latest.current.chrome === 'minimal' ? [] : search({ top: true }),
        codeEditorLanguage(language),
        commentSyntax(language, latest.current.filePath),
        commentKeys(),
        appTheme,
        language === 'astro' ? astroHighlight : appHighlight,
        codeDecorationField,
        revealFlash(),
        latest.current.stickyHeaders === true ? codeStickyScroll() : [],
        codeEditorInteractions(refs),
        formatKeymap(latest),
        latest.current.extensions ?? [],
        EditorView.updateListener.of((update) => {
          if (update.docChanged) {
            if (!update.transactions.some((transaction) => transaction.annotation(externalValue))) {
              const current = codeViewRef.current;
              assert(current !== undefined, 'CodeEditor: an edit has a code view');
              const next = editCodeView(current, update.state.doc.toString());
              codeViewRef.current = next;
              latest.current.onChange?.(next.source, codeSourceOffset(next, update.state.selection.main.head));
            }
          }
          if (update.selectionSet || update.docChanged) {
            reportSelection(update.state, refs);
          }
        }),
      ],
    }),
  });
  view.dispatch({
    effects: codeDecorations.of({
      active: latest.current.activeRange ?? undefined,
      components: latest.current.componentRanges ?? [],
    }),
  });
  return view;
}

/**
 * ⇧⌥F asks the caller to format. Above every other binding, so the Option character (Ï on a Mac) is never typed while a
 * caller formats; read from the latest props, so a caller that stops formatting lets the keys through again. The key is
 * read from its physical position (`event.code`) because a CodeMirror keymap never matches Option with a letter on a Mac:
 * there Option types a character, so `Shift-Alt-f` would only ever see Ï.
 */
function formatKeymap(latest: MutableRefObject<CodeEditorProps>): Extension {
  return Prec.highest(
    EditorView.domEventHandlers({
      keydown: (event) => {
        const format = latest.current.onFormat;
        if (format === undefined) {
          return false;
        }
        if (isFormatKey(event)) {
          event.preventDefault();
          format();
          return true;
        }
        return false;
      },
    }),
  );
}

/** Shift+Option+F (Shift+Alt+F), and no other modifier, on the key where F sits. */
function isFormatKey(event: KeyboardEvent): boolean {
  if (event.code !== 'KeyF') {
    return false;
  }
  if (event.ctrlKey) {
    return false;
  }
  if (event.metaKey) {
    return false;
  }
  if (event.shiftKey) {
    return event.altKey;
  }
  return false;
}

function reportSelection(state: EditorState, refs: CodeEditorRefs): void {
  const report = refs.latest.current.onSelectionChange;
  const current = refs.codeViewRef.current;
  if (report === undefined || current === undefined) {
    return;
  }
  const { from, to } = state.selection.main;
  report(from === to ? undefined : { from: codeSourceOffset(current, from), to: codeSourceOffset(current, to), source: current.source });
}

function codeEditorInteractions(refs: CodeEditorRefs) {
  return EditorView.domEventHandlers({
    click: (event, view) => codeEditorClick(event, view, refs),
    keydown: (event, view) => codeEditorModifier(view, { metaHeld: event.metaKey }),
    keyup: (event, view) => codeEditorModifier(view, { metaHeld: event.metaKey }),
    mousemove: (event, view) => codeEditorModifier(view, { metaHeld: event.metaKey }),
    blur: (_event, view) => codeEditorModifier(view, { metaHeld: false }),
  });
}

function codeEditorClick(event: MouseEvent, view: EditorView, refs: CodeEditorRefs): boolean {
  const { latest, codeViewRef } = refs;
  const shownPosition = view.posAtCoords({ x: event.clientX, y: event.clientY });
  if (shownPosition === null) {
    return false;
  }
  const current = codeViewRef.current;
  assert(current !== undefined, 'CodeEditor: a click has a code view');
  const position = codeSourceOffset(current, shownPosition);
  const component = latest.current.componentRanges?.find((range) => range.from <= position && position <= range.to);
  if (event.metaKey && component) {
    event.preventDefault();
    latest.current.onOpenComponent?.(component.name, component.id);
    return true;
  }
  latest.current.onPositionChange?.(position);
  return false;
}

function codeEditorModifier(view: EditorView, { metaHeld }: { readonly metaHeld: boolean }): false {
  view.dom.classList.toggle('cm-meta-held', metaHeld);
  return false;
}

function codeEditorDecorations(length: number, state: CodeDecorations) {
  const ranges = [];
  const active = codeEditorRangeWithin(state.active, length);
  if (active) {
    if (active.from > 0) {
      ranges.push(Decoration.mark({ class: 'cm-code-muted' }).range(0, active.from));
    }
    if (active.to < length) {
      ranges.push(Decoration.mark({ class: 'cm-code-muted' }).range(active.to, length));
    }
  }
  for (const component of state.components) {
    const range = codeEditorRangeWithin(component, length);
    if (range && range.from < range.to) {
      ranges.push(Decoration.mark({ class: 'cm-component-link' }).range(range.from, range.to));
    }
  }
  return Decoration.set(ranges, true);
}

function codeEditorRangeWithin(range: CodeEditorRange | undefined, length: number): CodeEditorRange | undefined {
  if (!range || range.from < 0 || range.to < range.from || range.to > length) {
    return undefined;
  }
  return range;
}

// A file with no grammar in the app (YAML, .env, a log): one token per line and no color, rather than the JavaScript
// grammar misreading it. Built from CodeMirror's own stream parser, so no dependency is added.
const plainTextLanguage = StreamLanguage.define<undefined>({
  name: 'plaintext',
  startState: () => undefined,
  token: (stream) => {
    stream.skipToEnd();
    // eslint-disable-next-line stacki/no-null -- CodeMirror's stream parser says "no style" with null.
    return null;
  },
});

export function codeEditorLanguage(language: string | undefined): LanguageSupport {
  if (language === 'astro' || language === 'html') {
    // HTML supplies structural editing while the official Astro TextMate
    // grammar supplies the colors, including embedded expressions and scripts.
    return html();
  }
  if (language === 'css') {
    return css();
  }
  if (language === 'toml') {
    return new LanguageSupport(tomlLanguage);
  }
  if (language === 'yaml') {
    return new LanguageSupport(yamlLanguage);
  }
  if (language === 'robots') {
    return new LanguageSupport(robotsLanguage);
  }
  if (language === 'plaintext') {
    return new LanguageSupport(plainTextLanguage);
  }
  if (language === 'markdown') {
    // MDX is mostly prose: highlight headings and fences instead of parsing it all as JS.
    return markdown({
      base: markdownLanguage,
      codeLanguages: [
        LanguageDescription.of({
          name: 'css',
          extensions: ['css'],
          // Given, not loaded: a loaded fence language arrives a tick after the
          // first paint, so its block would paint grey and then recolor.
          support: css(),
        }),
        LanguageDescription.of({
          name: 'javascript',
          alias: ['js', 'jsx', 'ts', 'tsx', 'typescript'],
          extensions: ['js', 'ts'],
          support: javascript({ typescript: true, jsx: true }),
        }),
      ],
    });
  }
  return javascript({ typescript: true });
}
