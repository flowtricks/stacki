import type { EntryRead } from '../../editor/entryQuery';
import { assert } from '../../../shared/core/assert';
import { pickerTree } from './pickerImports';
import { LIMITS } from '../../../shared/core/limits';
import { clipboardBlocks, clipboardContent, looksLikeMarkdown } from '../../../shared/page/paste/pasteSource';
import { writePaste } from '../../../shared/page/paste/pasteWrite';
import { useTranslate } from '../../lib/i18n/useTranslate';
import type { Translator } from '../../lib/i18n/localeContext';
import { pastedMarkdownHTML } from '../../../shared/page/paste/pasteMarkdown';
import { reportPastedImagesFailed } from '../../ui/pastedImages';
import Popup from '../../ui/Popup';
import { dataPickerPosition } from './dataPickerPosition';
import React, { useEffect, useRef, useState } from 'react';
import type { MutableRefObject } from 'react';
import DataPicker from './DataPicker';
import type { DataPickerProps } from './DataPicker';
import type { DataOrigin } from './dataPickerModel';
import type { NewPropHost } from './newPropModel';
import type { DataContext } from '../../editor/dataSuggest';
import type { ImportNeed } from '../../editor/dataSample';
import { resolvePick } from '../../editor/bindings';
import { deleteChipAtCaret } from './chipKeys';
import { richCopySelection, richPasteChips } from './richChipClipboard';
import { markSelectedChips, richChipPress } from './richChipSelection';
import './richChipSelection.css';
import { insertAtRange } from './fieldFocus';
import { CARET_BREAK_ATTRIBUTE, LITERAL_ATTRIBUTE, isDOMElement, nodesToHtml, isChippable, withoutTrailingBreaks } from './richContentModel';
import type { InlineNode } from './richContentModel';
import { richApplyLink, richContentNodes, richExec, richReadStates, richWrapTag, type FormatState, type RichTarget } from './richFormat';
import { RichFormatButtons, RichLinkField, richBubblePlace, type Bubble, type BubblePosition } from './RichFormatButtons';
export { INLINE_TAGS, isSimpleExpr, isInlineOnly, isChippable, nodesToHtml } from './richContentModel';
export type { InlineNode } from './richContentModel';

export interface RichContext extends DataContext {
  readonly entryNav?: DataPickerProps['entries'];
  readonly onStepItem?: DataPickerProps['onStepItem'];
  /** Reads a collection's representative entry, or (with `index`) the entry at that position. */
  readonly onNeedSample?: (collection: string, index?: number) => void;
  /** The file being bound, and the page it is shown on, for the picker's group headings. */
  readonly origin?: DataOrigin | undefined;
  readonly ensureQuery?: (collection: string) => string | undefined;
  /** Imports a data file's export the file does not read yet, and answers with the name it is read by. */
  readonly ensureImport?: (need: ImportNeed) => string | undefined;
  /** Reads one collection entry the file does not read yet (entryQuery.ts), and answers with the name it is read by. */
  readonly ensureEntry?: (entry: EntryRead) => string | undefined;
  /** The open component, when the file being bound is one: its picker offers new props. */
  readonly newProp?: NewPropHost | undefined;
}
export interface RichInsertAPI {
  readonly insert: (path: string) => void;
}
interface RichContentProps {
  readonly nodes: readonly InlineNode[];
  readonly onChange: (nodes: InlineNode[]) => void;
  readonly bindContext?: RichContext | undefined;
  readonly insertRef?: MutableRefObject<RichInsertAPI | undefined>;
}
interface ChipMenu {
  readonly chip: Element;
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly current: string;
}
export default function RichContent({ nodes, onChange, bindContext, insertRef }: RichContentProps) {
  const state = useRichState();
  const { hostRef } = state;
  const translate = useTranslate();
  const plainPaste = useRef(false);
  const emit = () => richEmit(state, onChange);
  const { onChipMouseDown, pickExpr } = richChipActions(state, emit);
  useRichSync(nodes, state);
  useRichCaret(state);
  useRichInsertion(insertRef, state, emit);
  useRichSelection(state);
  useRichPosition(state);
  const onBlur = useRichBlur(state);
  return (
    <>
      <div
        ref={hostRef}
        className="rich-content"
        data-app-undo=""
        contentEditable
        suppressContentEditableWarning
        spellCheck={false}
        onBlur={onBlur}
        onInput={emit}
        // This field holds one run of words: a rich paste keeps its words, marks and links, its blocks as lines and
        // none of its styles or images. Plain words, and a ⇧⌘V paste, come in exactly as they are, their line breaks
        // as the <br> this field writes for Enter.
        onPaste={(event) => {
          event.preventDefault();
          const plain = plainPaste.current;
          plainPaste.current = false;
          // A paste of words copied from a Content field brings its chips back (richChipClipboard.ts).
          if (plain || !richPasteChips(event.clipboardData)) {
            pasteInline(event.clipboardData, { plain, translate });
          }
          emit();
        }}
        // A copy or cut writes each chip as its {expression}, and Stacki's own payload beside it, so the chips come along.
        onCopy={(event) => {
          if (hostRef.current !== null && richCopySelection(hostRef.current, event.clipboardData)) {
            event.preventDefault();
          }
        }}
        onCut={(event) => {
          if (hostRef.current !== null && richCopySelection(hostRef.current, event.clipboardData)) {
            event.preventDefault();
            document.execCommand('delete');
            emit();
          }
        }}
        onMouseDown={onChipMouseDown}
        onKeyDown={(event) => {
          plainPaste.current = (event.metaKey || event.ctrlKey) && event.shiftKey && event.code === 'KeyV';
          // Keep formatting shortcuts local; Enter inserts <br> (inline field).
          if (event.key === 'Enter') {
            event.preventDefault();
            richLineBreak(hostRef.current ?? undefined);
            emit();
            return;
          }
          // Backspace against a chip takes that chip, and only that chip —
          // not the sentence it sits in.
          if (deleteChipAtCaret(hostRef.current ?? undefined, event)) {
            event.preventDefault();
            emit();
          }
        }}
      />
      <RichChipMenu state={state} bindContext={bindContext} pickExpr={pickExpr} />
      <RichBubble state={state} emit={emit} />
    </>
  );
}

/**
 * A line break at the caret. At the very end of the content a break alone has no line to put the caret on (the
 * browser shows a last empty line only with something after it), so the words typed next landed before it: the end
 * gets a second break marked as the caret's (CARET_BREAK_ATTRIBUTE), which the field never reads back.
 */
export function richLineBreak(host: HTMLElement | undefined): void {
  const selection = window.getSelection();
  const range = selection?.rangeCount ? selection.getRangeAt(0) : undefined;
  if (host === undefined || range === undefined || !host.contains(range.endContainer)) {
    document.execCommand('insertHTML', false, '<br>');
    return;
  }
  const after = document.createRange();
  after.setStart(range.endContainer, range.endOffset);
  after.setEnd(host, host.childNodes.length);
  const rest = Array.from(after.cloneContents().childNodes);
  // Nothing follows the caret but the caret's own break and the empty ends of markup the caret sits in (`</strong>`).
  const shows = (node: Node): boolean =>
    (node.textContent ?? '') !== '' ||
    (isDOMElement(node) &&
      (node.tagName === 'BR' ? !node.hasAttribute(CARET_BREAK_ATTRIBUTE) : node.querySelector(`br:not([${CARET_BREAK_ATTRIBUTE}]), img`) !== null));
  const atEnd = rest.every((node) => !shows(node));
  const held = rest.some((node) => isDOMElement(node) && node.hasAttribute(CARET_BREAK_ATTRIBUTE));
  if (atEnd && !held) {
    // Built here rather than by insertHTML, which drops a second break at the end and leaves the caret before the first.
    range.deleteContents();
    // At the end of inline markup (the last word bold), the break and what is typed next go after the markup, not
    // inside it: the next line is plain words, as it is after Enter anywhere else.
    let outer: Node | undefined;
    for (let node: Node | undefined = range.endContainer; node !== undefined && node !== host; node = node.parentNode ?? undefined) {
      outer = node.parentNode === host ? node : outer;
    }
    if (outer !== undefined && isDOMElement(outer) && outer.tagName !== 'BR') {
      range.setStartAfter(outer);
      range.collapse(true);
    }
    const line = document.createElement('br');
    const caret = document.createElement('br');
    caret.setAttribute(CARET_BREAK_ATTRIBUTE, '');
    range.insertNode(caret);
    range.insertNode(line);
    const next = document.createRange();
    next.setStartAfter(line);
    next.collapse(true);
    selection?.removeAllRanges();
    selection?.addRange(next);
    return;
  }
  document.execCommand('insertHTML', false, '<br>');
}

function useRichState() {
  const hostRef = useRef<HTMLDivElement>(null);
  const bubbleRef = useRef<HTMLDivElement>(null);
  const lastEmittedRef = useRef<string | undefined>(undefined);
  const savedRangeRef = useRef<Range | undefined>(undefined);
  const [bubble, setBubble] = useState<Bubble | undefined>(undefined);
  const [position, setPosition] = useState<BubblePosition | undefined>(undefined);
  const [states, setStates] = useState<FormatState>({}); // {bold, italic, …} at the selection
  const [linkMode, setLinkMode] = useState(false);
  // The chip menu: {chip, left, top, current}.
  const [chipMenu, setChipMenu] = useState<ChipMenu | undefined>(undefined);
  const [linkUrl, setLinkUrl] = useState('');

  const caretRef = useRef<Range | undefined>(undefined);
  return {
    hostRef,
    bubbleRef,
    lastEmittedRef,
    savedRangeRef,
    caretRef,
    bubble,
    setBubble,
    pos: position,
    setPos: setPosition,
    states,
    setStates,
    linkMode,
    setLinkMode,
    chipMenu,
    setChipMenu,
    linkUrl,
    setLinkUrl,
  };
}

type RichState = ReturnType<typeof useRichState>;
function useRichSync(nodes: readonly InlineNode[], state: RichState) {
  const { hostRef, lastEmittedRef } = state;
  const html = nodesToHtml(nodes, isChippable);

  // Load / external updates. lastEmittedRef holds the canonical html of the
  // nodes this editor last emitted, so an incoming value that matches it is
  // just our own edit echoing back through the app — leave the DOM (and the
  // caret) alone. Anything else is a real external change: an undo, a file
  // reload, a chip switched from elsewhere. Keying this off document focus
  // instead used to drop those updates whenever the field happened to hold
  // focus, which is exactly when an undo arrives.
  useEffect(() => {
    const element = hostRef.current;
    if (!element) {
      return;
    }
    if (html === lastEmittedRef.current) {
      return;
    }
    const focused = element.ownerDocument.activeElement === element;
    // Our own edit coming back in the page's spelling of it (a space the browser typed as U+00A0, template whitespace,
    // a break with nothing after it left out) is the same words: the field keeps what is typed, and the caret stays.
    if (focused && sameWords(html, lastEmittedRef.current ?? '')) {
      lastEmittedRef.current = html;
      return;
    }
    // A real change while typing (an undo, the file changed): the words are replaced and the caret kept where it was in them.
    const caret = focused ? caretOffset(element) : undefined;
    const before = element.textContent ?? '';
    element.innerHTML = html;
    lastEmittedRef.current = html;
    if (caret !== undefined) {
      placeCaret(element, caretAfterChange(before, element.textContent ?? '', caret));
    }
  }, [html, hostRef, lastEmittedRef]);
}

/** Whether two spellings of the field's HTML hold the same words and markup, whitespace and trailing breaks aside. */
export function sameWords(left: string, right: string): boolean {
  const words = (html: string) =>
    html
      .replace(/<br data-rich-caret="">/g, '')
      .replace(/&nbsp;|\u00A0/g, ' ')
      .replace(/(?:<br>\s*)+$/, '')
      .replace(/\s+/g, ' ')
      .trim();
  return words(left) === words(right);
}

/**
 * Where the caret goes when the field's words are replaced: it stays where it was in the words, and one that was where
 * the words changed (an undo, a redo) goes to the end of what changed, where typing goes on.
 */
export function caretAfterChange(before: string, after: string, caret: number): number {
  const shorter = Math.min(before.length, after.length);
  let prefix = 0;
  while (prefix < shorter && before[prefix] === after[prefix]) {
    prefix += 1;
  }
  let suffix = 0;
  while (suffix < shorter - prefix && before[before.length - 1 - suffix] === after[after.length - 1 - suffix]) {
    suffix += 1;
  }
  if (caret < prefix || before === after) {
    return caret;
  }
  const behind = before.length - caret;
  return behind < suffix ? after.length - behind : after.length - suffix;
}

// The caret as a count of characters before it, and back: the same place in the words after they are written again.
function caretOffset(element: HTMLElement): number | undefined {
  const selection = element.ownerDocument.getSelection();
  if (!selection?.rangeCount || !element.contains(selection.getRangeAt(0).endContainer)) {
    return undefined;
  }
  const range = element.ownerDocument.createRange();
  range.selectNodeContents(element);
  range.setEnd(selection.getRangeAt(0).endContainer, selection.getRangeAt(0).endOffset);
  return range.toString().length;
}

function placeCaret(element: HTMLElement, offset: number): void {
  const walker = element.ownerDocument.createTreeWalker(element, NodeFilter.SHOW_TEXT);
  let left = offset;
  for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
    const length = node.textContent?.length ?? 0;
    if (left <= length) {
      element.ownerDocument.getSelection()?.collapse(node, left);
      return;
    }
    left -= length;
  }
  element.ownerDocument.getSelection()?.collapse(element, element.childNodes.length);
}
function richEmit(state: RichState, onChange: RichContentProps['onChange']): void {
  const { hostRef, lastEmittedRef } = state;
  const element = hostRef.current;
  if (!element) {
    return;
  }
  // A break with nothing after it shows nothing on the page: it is not written, however the words after it went. The
  // field keeps its empty last line while it is being typed in, and the break comes back with the next word.
  const next = withoutTrailingBreaks(richContentNodes(element));
  // Canonical, not el.innerHTML: the app hands the nodes back with ids
  // added and the browser normalises markup as you type, so only the
  // serialised form is comparable on the way back in.
  lastEmittedRef.current = nodesToHtml(next, isChippable);
  onChange(next);
}
function useRichCaret(state: RichState): void {
  const { hostRef, caretRef } = state;
  // Where the caret is, saved whenever it is inside the editor. The bubble
  // below only tracks real selections; inserting data needs the collapsed
  // caret too, and by the time the picker is open focus has left the editor.

  useEffect(() => {
    const onSelectionChange = () => {
      const element = hostRef.current;
      const selection = window.getSelection();
      if (!element) {
        return;
      }
      // Chips inside the selection show a fill; they are unmarked as soon as it leaves them.
      markSelectedChips(element);
      if (!selection?.rangeCount) {
        return;
      }
      const range = selection.getRangeAt(0);
      if (element.contains(range.commonAncestorContainer)) {
        caretRef.current = range.cloneRange();
      }
    };
    document.addEventListener('selectionchange', onSelectionChange);
    return () => document.removeEventListener('selectionchange', onSelectionChange);
  }, [hostRef, caretRef]);
}
function useRichInsertion(insertRef: RichContentProps['insertRef'], state: RichState, emit: () => void) {
  const { hostRef, caretRef } = state;
  // Dropping data in from outside — the Content field's own insert button.
  useEffect(() => {
    if (!insertRef) {
      return undefined;
    }
    insertRef.current = {
      insert(path: string) {
        const element = hostRef.current;
        if (!element) {
          return;
        }
        element.focus();
        const chip = element.ownerDocument.createElement('span');
        chip.className = 'expr-chip';
        chip.setAttribute('contenteditable', 'false');
        chip.setAttribute('data-expr', `{${path}}`);
        chip.textContent = path;
        // Over the selection the caret last had in the field, or at its end.
        insertAtRange(element, caretRef.current, chip);
        emit();
      },
    };
    return () => {
      insertRef.current = undefined;
    };
  });
}
function useRichSelection(state: RichState): void {
  const { linkMode, hostRef, savedRangeRef, setBubble, setStates } = state;
  // Selection bubble: track selections anchored inside the editor.
  useEffect(() => {
    const onSelectionChange = () => {
      if (linkMode) {
        return;
      } // keep the bubble while typing a URL
      const element = hostRef.current;
      const selection = window.getSelection();
      if (
        !element ||
        !selection ||
        selection.rangeCount === 0 ||
        selection.isCollapsed ||
        !element.contains(selection.anchorNode) ||
        !element.contains(selection.focusNode)
      ) {
        setBubble(undefined);
        return;
      }
      const rect = selection.getRangeAt(0).getBoundingClientRect();
      if (!rect.width && !rect.height) {
        setBubble(undefined);
        return;
      }
      savedRangeRef.current = selection.getRangeAt(0).cloneRange();
      setBubble({ x: rect.left + rect.width / 2, top: rect.top, bottom: rect.bottom });
      setStates(richReadStates(hostRef.current ?? undefined));
    };
    document.addEventListener('selectionchange', onSelectionChange);
    return () => document.removeEventListener('selectionchange', onSelectionChange);
  }, [hostRef, savedRangeRef, linkMode, setBubble, setStates]);
}
function useRichPosition(state: RichState): void {
  const { bubbleRef, bubble, linkMode, setPos: setPosition } = state;
  // Measure the rendered bubble and keep it inside the window: clamp
  // horizontally, and flip below the selection when it would hit the titlebar.
  React.useLayoutEffect(() => {
    const element = bubbleRef.current;
    if (!bubble || !element) {
      setPosition(undefined);
      return;
    }
    setPosition(richBubblePlace(bubble, element));
  }, [bubble, linkMode, bubbleRef, setPosition]);
}
// The panel's presses: the shared formatting (richFormat.ts) on this field's
// own editable element, then the new content out and the buttons relit.
const richTarget = (state: RichState): RichTarget => ({
  host: state.hostRef.current ?? undefined,
  savedRange: state.savedRangeRef,
});
function richSettle(state: RichState, emit: () => void): void {
  emit();
  state.setStates(richReadStates(state.hostRef.current ?? undefined));
}
function richApplyLinkField(state: RichState, emit: () => void): void {
  const { linkUrl, setLinkMode, setLinkUrl } = state;
  setLinkMode(false);
  setLinkUrl('');
  if (richApplyLink(richTarget(state), linkUrl)) {
    richSettle(state, emit);
  }
}
function richChipActions(state: RichState, emit: () => void) {
  const { chipMenu, setChipMenu } = state;
  // Clicking a chip offers the other values in scope. A press that moves instead selects from
  // the chip, and a Shift, double or triple click is a selection too (richChipSelection.ts).
  const onChipMouseDown = (event: React.MouseEvent<HTMLDivElement>) => {
    richChipPress(event.nativeEvent, event.currentTarget, {
      onClick: (chip) => {
        const rect = chip.getBoundingClientRect();
        setChipMenu({
          chip,
          ...dataPickerPosition(rect),
          current: (chip.getAttribute('data-expr') || '').replace(/^\{|\}$/g, ''),
        });
      },
    });
  };

  const pickExpr = (insert: string) => {
    const chip = chipMenu?.chip;
    setChipMenu(undefined);
    if (!chip) {
      return;
    }
    chip.setAttribute('data-expr', '{' + insert + '}');
    chip.textContent = insert;
    emit();
  };

  return { onChipMouseDown, pickExpr };
}
function RichChipMenu({
  state,
  bindContext,
  pickExpr,
}: {
  readonly state: RichState;
  readonly bindContext: RichContext | undefined;
  readonly pickExpr: (path: string) => void;
}) {
  const { chipMenu } = state;
  if (!chipMenu) {
    return undefined;
  }
  return (
    <Popup
      mode="popover"
      portal={false}
      onClose={() => state.setChipMenu(undefined)}
      className="dd-popup bind-menu"
      style={{ left: chipMenu.left, top: chipMenu.top, width: chipMenu.width }}
    >
      <DataPicker
        tree={pickerTree(bindContext || {})}
        current={chipMenu.current}
        entries={bindContext?.entryNav ?? undefined}
        {...(bindContext?.onStepItem ? { onStepItem: bindContext.onStepItem } : {})}
        onPick={(path, need) => pickExpr(resolvePick(path, need, bindContext ?? undefined))}
        onExpand={(node, index) => node.query && bindContext?.onNeedSample?.(node.query.collection, index)}
        origin={bindContext?.origin}
        footer={false}
        propSettings={bindContext?.newProp?.propSettings}
      />
    </Popup>
  );
}
function RichBubble({ state, emit }: { readonly state: RichState; readonly emit: () => void }) {
  const { bubble, bubbleRef, pos: position, linkMode } = state;
  if (!bubble) {
    return undefined;
  }
  const style: React.CSSProperties = {
    left: position ? position.left : bubble.x,
    top: position ? position.top : bubble.top - 10,
    visibility: position ? 'visible' : 'hidden',
  };
  return (
    <div ref={bubbleRef} className={`rich-bubble ${position?.below ? 'below' : ''}`} style={style} onMouseDown={(event) => event.stopPropagation()}>
      {linkMode ? <RichLinkInput state={state} emit={emit} /> : <RichButtons state={state} emit={emit} />}
    </div>
  );
}
function RichLinkInput({ state, emit }: { readonly state: RichState; readonly emit: () => void }) {
  const { linkUrl, setLinkUrl, setLinkMode } = state;
  return (
    <RichLinkField
      value={linkUrl}
      onChange={setLinkUrl}
      onApply={() => richApplyLinkField(state, emit)}
      onCancel={() => {
        setLinkMode(false);
        setLinkUrl('');
      }}
    />
  );
}
function RichButtons({ state, emit }: { readonly state: RichState; readonly emit: () => void }) {
  return (
    <RichFormatButtons
      states={state.states}
      onExec={(command) => {
        richExec(richTarget(state), command);
        richSettle(state, emit);
      }}
      onWrap={(tag) => {
        if (richWrapTag(richTarget(state), tag)) {
          richSettle(state, emit);
        }
      }}
      onLink={() => state.setLinkMode(true)}
    />
  );
}
function useRichBlur(state: RichState): () => void {
  const { linkMode, setBubble } = state;
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(
    () => () => {
      if (timer.current !== undefined) {
        clearTimeout(timer.current);
      }
    },
    [],
  );
  return () => {
    if (timer.current !== undefined) {
      clearTimeout(timer.current);
    }
    timer.current = setTimeout(() => {
      timer.current = undefined;
      setBubble((bubble) => (linkMode ? bubble : undefined));
    }, 150);
  };
}

function pasteInline(data: DataTransfer, options: { readonly plain: boolean; readonly translate: Translator }): void {
  const clipboard = clipboardContent(data);
  if (options.plain || (clipboard.html === '' && !looksLikeMarkdown(clipboard.text))) {
    document.execCommand('insertHTML', false, plainPasteHTML(clipboard.text));
    return;
  }
  const blocks = clipboardBlocks(clipboard, { parser: new DOMParser(), markdownHTML: pastedMarkdownHTML });
  const written = writePaste(blocks, { blocks: 'inline', tables: 'lines', markdown: false, image: () => ({ kind: 'drop' }) }, 'inline');
  if (written.html !== '') {
    document.execCommand('insertHTML', false, literalBraces(written.html));
  }
  reportPastedImagesFailed(written.dropped, options.translate);
}

// Braces that are pasted are words, never a binding: each run of text holding one is marked as literal.
function literalBraces(html: string): string {
  const holder = document.createElement('template');
  holder.innerHTML = html;
  const walker = holder.content.ownerDocument.createTreeWalker(holder.content, NodeFilter.SHOW_TEXT);
  const texts: Node[] = [];
  for (let node = walker.nextNode(); node !== null && texts.length < LIMITS.treeNodesMax; node = walker.nextNode()) {
    if (/[{}]/.test(node.textContent ?? '')) {
      texts.push(node);
    }
  }
  for (const text of texts) {
    const literal = holder.content.ownerDocument.createElement('span');
    literal.setAttribute(LITERAL_ATTRIBUTE, '');
    text.parentNode?.replaceChild(literal, text);
    literal.append(text);
  }
  return holder.innerHTML;
}

/** Pasted text as markup that holds only its characters and its line breaks. */
// Inside a literal run: pasted text is text, braces and all (LITERAL_ATTRIBUTE).
export function plainPasteHTML(text: string): string {
  const escaped = text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const html = escaped.replace(/\r\n?/g, '\n').replace(/\n/g, '<br>');
  assert(!/<(?!br>)/.test(html), 'Pasted markup holds only line breaks');
  return html === '' ? '' : `<span ${LITERAL_ATTRIBUTE}="">${html}</span>`;
}
