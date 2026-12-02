// One run of words with inline marks, for HTML a component writes where only inline content is valid (`<h1
// set:html={title} />`, shared/page/htmlContentModel.ts). It looks and sits like the panel's other text inputs and
// grows with its words; selecting words shows a small bubble over them with the inline marks (InlineFormatBubble.tsx),
// and ⌘B, ⌘I and ⌘K do the same from the keyboard. There are no paragraphs, lists, headings or images to choose:
//
//   - Enter does nothing (a heading or a button has no second paragraph to start); ⇧Enter breaks the line with a
//     <br>, which is valid inside every inline host.
//   - A paste comes in as the canvas's line of words does (richPaste.ts `line`): blocks become lines, marks and links
//     stay, images and tables' structure are left out.
//   - Everything written goes through inlineWritten (inlineHtmlModel.ts), so the stored value is always inline HTML.
//   - A stored value holding more than that (several paragraphs, a list) is shown as lines and marked with a tooltip;
//     nothing is written until the person edits, so opening the field never rewrites it.
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type MutableRefObject } from 'react';
import { MOD } from './richToolbarTools';
import { HtmlLinkEditor, type LinkBubble } from './HtmlLinkEditor';
import { InlineFormatBubble, type InlineBubblePlace } from './InlineFormatBubble';
import { inlineProjection, inlineWritten } from './inlineHtmlModel';
import { applyInlineShortcut, applyLink, EMPTY_FORMAT, inCode, performAction, rangeIn, readFormat, removeLink, type FormatState } from './richTextCommands';
import { inlineKeyAction, toolAction, type InlineTool } from './inlineHtmlKeys';
import { inlineShortcut } from './richTextModel';
import { clipboardContent } from '../../shared/page/paste/pasteSource';
import { pastedMarkdownHTML } from '../../shared/page/paste/pasteMarkdown';
import { pasteRichText } from '../../shared/page/richPaste';
import { richHistoryOf } from '../../shared/page/richBlockDom';
import { assert } from '../../shared/core/assert';
import { useTranslate } from '../lib/i18n/useTranslate';
import TipAnchor from './TipAnchor';
import './richText.css';
import './inlineHtml.css';

interface Props {
  readonly value: string;
  readonly label: string;
  readonly placeholder?: string | undefined;
  readonly onChange: (html: string) => void;
}

export default function InlineHtmlField(props: Props) {
  const translate = useTranslate();
  const projection = inlineProjection(props.value, document);
  assert(projection.kind === 'inline', 'InlineHtmlField: the caller opens only values the field can hold (inlineProjection)');
  const host = useRef<HTMLDivElement>();
  const editor = useInlineEditor({ host, html: projection.html, value: props.value, onChange: props.onChange });
  return (
    <div className={`inline-html-field${projection.reshaped ? ' is-reshaped' : ''}`}>
      <TipAnchor className="inline-html-anchor" text={projection.reshaped ? translate('ui.inlineHtml.reshaped') : undefined}>
        <div
          ref={(element) => {
            host.current = element ?? undefined;
          }}
          className="inline-html-content"
          role="textbox"
          aria-label={props.label}
          aria-multiline="false"
          data-placeholder={props.placeholder ?? ''}
          contentEditable
          suppressContentEditableWarning
          spellCheck
          onInput={(event) => {
            typedMark(event.currentTarget, event.nativeEvent);
            editor.emit();
          }}
          onKeyDown={(event) => keyDown(event, editor)}
          onPaste={(event) => {
            event.preventDefault();
            paste(event.currentTarget, event.clipboardData);
            editor.emit();
          }}
          onDrop={(event) => event.preventDefault()}
          onClick={(event) => {
            // A click places the caret in a link; ⌘-click opens it, as in the full editor.
            const link = event.target instanceof Element ? (event.target.closest('a') ?? undefined) : undefined;
            if (link !== undefined) {
              event.preventDefault();
            }
          }}
          onBlur={() => editor.setBubble(undefined)}
        />
      </TipAnchor>
      {editor.bubble?.kind === 'tools' && <InlineFormatBubble place={editor.bubble.place} format={editor.format} onTool={(tool) => editor.press(tool)} />}
      {editor.link !== undefined && (
        <HtmlLinkEditor
          bubble={editor.link}
          onEdit={() => editor.setLink(editor.link === undefined ? undefined : { ...editor.link, kind: 'edit' })}
          onApply={(href) => editor.linkEdit((element) => applyLink(element, href))}
          onRemove={() => editor.linkEdit(removeLink)}
          onClose={() => editor.linkEdit(() => undefined)}
        />
      )}
    </div>
  );
}

type Bubble = { readonly kind: 'tools'; readonly place: InlineBubblePlace };

interface InlineEditor {
  readonly emit: () => void;
  readonly bubble: Bubble | undefined;
  readonly setBubble: (bubble: Bubble | undefined) => void;
  readonly link: LinkBubble | undefined;
  readonly setLink: (link: LinkBubble | undefined) => void;
  readonly format: FormatState;
  readonly press: (tool: InlineTool) => void;
  readonly linkEdit: (edit: (element: HTMLElement) => void) => void;
  readonly host: MutableRefObject<HTMLDivElement | undefined>;
}

function useInlineEditor(options: {
  readonly host: MutableRefObject<HTMLDivElement | undefined>;
  readonly html: string;
  readonly value: string;
  readonly onChange: (html: string) => void;
}): InlineEditor {
  const { host, html, value, onChange } = options;
  const emitted = useRef<string>();
  const seen = useRef<string>();
  const saved = useRef<Range>();
  const [bubble, setBubble] = useState<Bubble>();
  const [link, setLink] = useState<LinkBubble>();
  const [format, setFormat] = useState<FormatState>(EMPTY_FORMAT);
  // A value that changed and is not the one this field wrote is news from outside (a canvas edit, undo): it is shown,
  // before the frame is painted, so the field never draws empty first.
  useLayoutEffect(() => {
    const changed = value !== seen.current;
    seen.current = value;
    if (host.current !== undefined && changed && value !== emitted.current) {
      host.current.innerHTML = html;
      emitted.current = value;
      markEmpty(host.current);
    }
  });
  useEffect(() => {
    const track = (): void => {
      const element = host.current;
      const range = element === undefined ? undefined : rangeIn(element);
      if (element === undefined || range === undefined) {
        return;
      }
      saved.current = range.cloneRange();
      const next = readFormat(element);
      setFormat(next);
      setBubble(range.collapsed ? undefined : { kind: 'tools', place: placeOf(range) });
      setLink((open) => (open?.kind === 'edit' ? open : linkView(element, next)));
    };
    document.addEventListener('selectionchange', track);
    return () => document.removeEventListener('selectionchange', track);
  }, [host]);
  const restore = (): HTMLDivElement | undefined => {
    const element = host.current;
    if (element === undefined) {
      return undefined;
    }
    element.focus();
    const range = saved.current;
    if (range !== undefined && element.contains(range.commonAncestorContainer)) {
      const selection = window.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(range);
    }
    return element;
  };
  const emit = (): void => {
    const element = host.current;
    if (element === undefined) {
      return;
    }
    markEmpty(element);
    const written = inlineWritten(element.innerHTML, document);
    if (written !== emitted.current) {
      emitted.current = written;
      onChange(written);
    }
  };
  const press = (tool: InlineTool): void => {
    const element = restore();
    if (element === undefined) {
      return;
    }
    const action = toolAction(tool);
    if (action.kind === 'link') {
      setBubble(undefined);
      setLink(linkEdit(element, readFormat(element)));
      return;
    }
    performAction(element, action);
    emit();
    setFormat(readFormat(element));
  };
  const linkEditDone = (edit: (element: HTMLElement) => void): void => {
    const element = restore();
    if (element !== undefined) {
      edit(element);
      emit();
    }
    setLink(undefined);
  };
  return { emit, bubble, setBubble, link, setLink, format, press, linkEdit: linkEditDone, host };
}

function keyDown(event: KeyboardEvent<HTMLDivElement>, editor: InlineEditor): void {
  const mod = MOD === '⌘' ? event.metaKey : event.ctrlKey;
  const action = inlineKeyAction({ key: event.key, code: event.code, mod, shift: event.shiftKey, alt: event.altKey });
  if (action === 'browser') {
    return;
  }
  event.preventDefault();
  if (action === 'ignore') {
    return;
  }
  if (action === 'break') {
    document.execCommand('insertLineBreak');
    editor.emit();
    return;
  }
  editor.press(action);
}

// `**words**`, `_words_`, `` `code` `` and `~~words~~` typed around words mark them, as in the full editor.
function typedMark(element: HTMLElement, event: Event): void {
  if (!(event instanceof InputEvent) || event.inputType !== 'insertText' || event.data === null || inCode(element)) {
    return;
  }
  if (!'*_`~'.includes(event.data)) {
    return;
  }
  const range = rangeIn(element);
  const node = range?.startContainer;
  if (range !== undefined && node instanceof Text) {
    const shortcut = inlineShortcut(node.data.slice(0, range.startOffset));
    if (shortcut !== undefined) {
      applyInlineShortcut(element, shortcut);
    }
  }
}

// The paste pipeline's line of words: no images, tables as lines, blocks as lines joined by <br>.
function paste(element: HTMLElement, data: DataTransfer): void {
  const clipboard = clipboardContent(data);
  pasteRichText(
    { host: element, history: richHistoryOf(element), kind: 'line', tables: 'lines', markdown: false, images: undefined, markdownHTML: pastedMarkdownHTML },
    { clipboard, plain: false },
  );
}

// Above the selected words, in window pixels: the bubble is placed on the body, out of the panel's clipping.
function placeOf(range: Range): InlineBubblePlace {
  const rect = range.getBoundingClientRect();
  return { x: rect.left + rect.width / 2, top: rect.top, bottom: rect.bottom };
}

// The link under the caret, shown under the field with its address.
function linkView(element: HTMLElement, format: FormatState): LinkBubble | undefined {
  if (format.link === undefined) {
    return undefined;
  }
  return { kind: 'view', href: format.link.getAttribute('href') ?? '', place: underField(element) };
}

function linkEdit(element: HTMLElement, format: FormatState): LinkBubble {
  return { kind: 'edit', href: format.link?.getAttribute('href') ?? '', place: underField(element) };
}

function underField(element: HTMLElement): { readonly top: number; readonly left: number } {
  return { top: element.offsetHeight + 4, left: 0 };
}

// An empty field shows its placeholder.
function markEmpty(element: HTMLElement): void {
  element.dataset['empty'] = String((element.textContent ?? '') === '' && element.querySelector('br') === null);
}
