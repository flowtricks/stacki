// Stacki's rich text editor: a contentEditable kept to the HTML a site's
// content uses. The toolbar shows what the caret is in; Markdown typed at the
// start of a line or around a word becomes the formatting it stands for; a
// paste keeps its headings, lists and links but none of its styles; a link
// under the caret shows a bubble to open, change or remove it. Opening a field
// never rewrites its HTML: only an edit writes, and markup the editor cannot
// show locks the visual editor rather than being dropped (htmlFieldModel.ts).
// It has no source view of its own: the `{}` on the field's label shows the content as saved.
import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type MutableRefObject } from 'react';
import { chooseAsset } from './assetPick';
import { assetValueFor } from './assetPath';
import { HtmlLinkEditor, type LinkBubble, type LinkBubblePlace } from './HtmlLinkEditor';
import { HtmlToolbar, MOD } from './HtmlToolbar';
import { containsHTML, editableHTML } from './htmlFieldModel';
import { HtmlImageRing, useHtmlImages, type RichImages } from './HtmlImages';
import { HtmlImagePopover } from './HtmlImagePopover';
import { imageFacts } from './richImageEdits';
import { GfmTableMenu, GfmTablePicker, insertGfmTable, performGfmTableAction } from './GfmTableTools';
import { isGfmTable } from './gfmTables';
import { GfmTableGrips } from './GfmTableGrips';
import { insertFootnote, taskBoxAt, toggleTask, toggleTaskList } from './richGfm';
import { restoredImagesHTML, showImage, shownImagesHTML } from './richTextImages';
import { RICH_HISTORY_EVENT } from '../editor/canvasTextFocus';
import { clipboardContent } from '../../shared/page/paste/pasteSource';
import { preparePastedImages } from '../../shared/ipc/pasteImagePrepare';
import { pendingImageElement, settlePendingImage, withoutPendingImages } from '../../shared/page/paste/pendingImages';
import { pasteRichText, type RichPasteOutcome } from '../../shared/page/richPaste';
import {
  deleteBesideRichMedia,
  keepTypingInBlocks,
  selectRichMedia,
  isSpareRichLine,
  leaveQuoteOnEnter,
  richElement,
  richHistoryOf,
  withoutTypingResidue,
  tidyRichContent,
  withoutTrailingEmptyBlocks,
} from '../../shared/page/richBlockDom';
import {
  applyBlockShortcut,
  applyInlineShortcut,
  applyLink,
  EMPTY_FORMAT,
  inCode,
  inParagraph,
  insertBlock,
  lineBeforeCaret,
  performAction,
  rangeIn,
  readFormat,
  removeLink,
  shortcutAction,
  type FormatState,
  type RichTextAction,
} from './richTextCommands';
import { blockShortcut, inlineShortcut, linkAddress, proseCounts, textCounts, type Block, type TextCounts } from './richTextModel';
import { KEPT_CLASS } from '../../shared/page/markdownRead';
import Menu, { type MenuEntry } from './Menu';
import { PlusIcon } from './Icons';
import './contentInputs.css';
import './richText.css';
import './richTextGfm.css';
import { useTranslate } from '../lib/i18n/useTranslate';
import { useFieldPaste, pasteSurface, bringPastedImages, type PasteAs, type FieldPaste } from './htmlFieldPaste';
import { HtmlTableMenu, performTableAction, tableCaretIn, type TableCaret } from './HtmlTableMenu';
import type { MessageKey, Translator } from '../lib/i18n/localeContext';
import { reportActionToast } from './errorNotices';
import { RichBodyTools, type RichBody } from './RichBodyTools';
import { refusedConstruct, type RefusedConstruct } from './richTextFormat';
import TipAnchor from './TipAnchor';

interface Props {
  readonly value: string;
  readonly label?: string | undefined;
  /**
   * Rich text a component's slot holds: a `+` beside an empty block chooses what the block is (a heading, a quote, a
   * list, an image, a video …), and video is content the editor keeps. Off for CMS fields, which keep their list.
   */
  readonly blocks?: 'insert' | undefined;
  /** Project images in the text: a Markdown body of a project's own entry holds them. */
  readonly images?: RichImages | undefined;
  /** What a paste may bring in, for text that is not kept as HTML: Markdown, or a CMS's own rich text blocks. */
  readonly pasteAs?: PasteAs | undefined;
  /**
   * A Markdown body (MarkdownField.tsx): what its format holds, which decides its block tools and refuses a paste it
   * cannot hold, and the code-block pickers, HTML previews and heading links drawn over it (RichBodyTools.tsx).
   */
  readonly body?: RichBody | undefined;
  /** A Markdown body: what its format has beyond CommonMark (MarkdownField.tsx); absent for HTML. */
  readonly markdown?: MarkdownScope | undefined;
  readonly onChange: (value: string) => void;
}

/** What a Markdown body's format offers: GFM's tables, task lists and footnotes, and in MDX Astro's `<Image />`. */
export interface MarkdownScope {
  readonly gfm: boolean;
  readonly mdx: boolean;
  /** The project's installed Astro, which decides the `<Image />` settings offered. */
  readonly astroVersion: string | undefined;
}

// The live editor and what it remembers between events.
interface Editor {
  readonly host: MutableRefObject<HTMLDivElement | undefined>;
  /** The last selection inside the text, put back before a toolbar action. */
  readonly saved: MutableRefObject<Range | undefined>;
  /** Set by ⇧⌘V, so the paste that follows comes in as plain text. */
  readonly plainPaste: MutableRefObject<boolean>;
  readonly emit: () => void;
  readonly restore: () => HTMLDivElement | undefined;
}

type PastingEditor = Editor & { readonly emitLatest: () => void };

export default function HtmlField({ value, label, blocks, images, pasteAs, body, markdown, onChange }: Props) {
  const translate = useTranslate();
  const fieldLabel = label ?? translate('ui.htmlField.label');
  const projection = editableHTML(value, document, { media: blocks === 'insert' });
  const pasting = useFieldPaste({ value, images, pasteAs, media: blocks === 'insert' });
  const state = useHtmlEditor({ value, projection, media: blocks === 'insert', resolve: pasting.resolve, onReset: pasting.reset, onChange });
  const { editor, bubble, setBubble } = state;
  const image = useHtmlImages(editor, images);
  // The toolbar button the component menu opens from while it is open: the Component tool, or More when it is there.
  const [inserting, setInserting] = useState<HTMLElement>();
  const gfm = markdown?.gfm === true && !projection.restricted;
  const [picker, setPicker] = useState<{ readonly top: number; readonly left: number }>();
  const gfmTool = (tool: 'table' | 'taskList' | 'footnote', anchor: HTMLElement | undefined): void => {
    if (tool === 'table') {
      const field = editor.host.current?.closest('.html-field');
      const box = field?.getBoundingClientRect();
      const rect = anchor?.getBoundingClientRect();
      setPicker(
        box === undefined || rect === undefined ? { top: 44, left: 8 } : { top: rect.bottom - box.top + 4, left: Math.max(rect.left - box.left - 60, 8) },
      );
      return;
    }
    const element = editor.restore();
    if (element === undefined) {
      return;
    }
    if (tool === 'taskList') {
      if (!toggleTaskList(element)) {
        state.run({ kind: 'list', list: 'ul' });
        toggleTaskList(element);
      }
    } else {
      insertFootnote(element);
    }
    editor.emit();
  };
  return (
    <div className={blocks === 'insert' ? 'html-field html-field-blocks' : 'html-field'}>
      <HtmlToolbar
        format={state.format}
        locked={projection.restricted}
        onAction={state.run}
        onImage={images === undefined || projection.restricted ? undefined : image.insert}
        onGfm={gfm ? gfmTool : undefined}
        features={body?.capabilities.features}
        onComponent={() => {
          const toolbar = editor.host.current?.closest('.html-field')?.querySelector('.html-toolbar');
          const anchor = toolbar?.querySelector<HTMLElement>('[data-tool="component"]') ?? toolbar?.querySelector<HTMLElement>('.html-tool-more') ?? undefined;
          setInserting(anchor);
        }}
      />
      <HtmlBody {...{ label: fieldLabel, projection, editor, blocks, pasting, body }} tasks={gfm} onAction={state.run} onPress={image.press} />
      {body !== undefined && (
        <RichBodyTools
          host={editor.host}
          body={body}
          editable={!projection.restricted}
          inserting={inserting}
          onInsertClose={() => setInserting(undefined)}
          onEdit={editor.emit}
          onRestore={editor.restore}
        />
      )}
      {image.bubble && <HtmlImageRing ring={image.bubble.ring} />}
      {image.bubble && (
        <HtmlImagePopover
          key={image.bubble.element.getAttribute('src') ?? ''}
          facts={imageFacts(image.bubble.element)}
          scope={{ markdown: markdown !== undefined, mdx: markdown?.mdx === true, astroVersion: markdown?.astroVersion }}
          place={image.bubble.place}
          ring={image.bubble.ring}
          onChange={(change) => image.bubble && image.change(image.bubble, change)}
          onReplace={() => image.bubble && image.replace(image.bubble)}
          onRemove={() => image.bubble && image.remove(image.bubble)}
          onClose={image.close}
        />
      )}
      {picker && (
        <GfmTablePicker
          place={picker}
          onClose={() => setPicker(undefined)}
          onPick={(rows, columns) => {
            setPicker(undefined);
            const element = editor.restore();
            if (element !== undefined) {
              insertGfmTable(element, rows, columns);
              editor.emit();
            }
          }}
        />
      )}
      {bubble && (
        <HtmlLinkEditor
          bubble={bubble}
          onEdit={() => setBubble({ ...bubble, kind: 'edit' })}
          onApply={(href) => linkEdit(editor, (element) => applyLink(element, href), state.closeBubble)}
          onRemove={() => linkEdit(editor, removeLink, state.closeBubble)}
          onClose={state.closeBubble}
        />
      )}
      {blocks === 'insert' && !projection.restricted && <BlockInsert editor={editor} place={state.plus} onAction={state.run} />}
      {state.table && gfm && isGfmTable(state.table.cell.closest('table') ?? document.createElement('table')) && (
        <GfmTableMenu
          place={state.table}
          onAction={(action) => {
            const element = editor.host.current;
            if (element !== undefined && state.table !== undefined && element.contains(state.table.cell)) {
              performGfmTableAction(element, state.table.cell, action);
              editor.emit();
            }
          }}
        />
      )}
      {state.table && gfm && editor.host.current !== undefined && isGfmTable(state.table.cell.closest('table') ?? document.createElement('table')) && (
        <GfmTableGrips host={editor.host.current} cell={state.table.cell} onMoved={editor.emit} />
      )}
      {state.table && !projection.restricted && !gfm && (
        <HtmlTableMenu
          place={state.table}
          onAction={(action) => {
            const element = editor.host.current;
            if (element !== undefined && state.table !== undefined && element.contains(state.table.cell)) {
              performTableAction(element, state.table.cell, action);
              editor.emit();
            }
          }}
        />
      )}
      <HtmlFooter words={state.counts.words} characters={state.counts.characters} />
    </div>
  );
}

// The editor's state: the live text, what the caret is in, the link bubble, the
// counts, and the actions the toolbar and keyboard run.
function useHtmlEditor(options: {
  readonly value: string;
  readonly projection: ReturnType<typeof editableHTML>;
  readonly media: boolean;
  /** How images are shown while edited; undefined where their addresses are shown as written. */
  readonly resolve: RichImages['resolve'] | undefined;
  /** The content was replaced from outside: pasted images still on their way belong to what was there before. */
  readonly onReset: () => void;
  readonly onChange: (value: string) => void;
}) {
  const { value, projection, media, resolve, onReset, onChange } = options;
  const [table, setTable] = useState<TableCaret>();
  const [plus, setPlus] = useState<BlockPlace>();
  const host = useRef<HTMLDivElement>();
  const saved = useRef<Range>();
  const plainPaste = useRef(false);
  const emitted = useRef<string>();
  // The content as it came from outside: what typing leaves behind is told from the author's own by it.
  const opened = useRef(value);
  const [format, setFormat] = useState<FormatState>(EMPTY_FORMAT);
  const [bubble, setBubble] = useState<LinkBubble>();
  const [counts, setCounts] = useState(textCounts(''));
  const refresh = (): void => {
    if (host.current !== undefined) {
      markEmpty(host.current);
      setCounts(fieldCounts(host.current));
    }
  };
  // The value the field was last drawn from. Only a value that changed can be news from outside: a render in between
  // an edit and the parent taking it still holds the one before, and must not put the old content back.
  const seen = useRef<string>();
  useEffect(() => {
    const changed = value !== seen.current;
    seen.current = value;
    if (host.current && changed && value !== emitted.current) {
      onReset();
      host.current.innerHTML = resolve === undefined ? projection.html : shownImagesHTML(projection.html, resolve, document);
      emitted.current = value;
      opened.current = value;
      refresh();
    } else if (host.current && resolve !== undefined) {
      // The project's files may have arrived or changed since the images were last shown.
      for (const element of host.current.querySelectorAll('img')) {
        showImage(element, resolve);
      }
    }
  });
  const editor: Editor = {
    host,
    saved,
    plainPaste,
    emit: () => {
      if (host.current !== undefined) {
        // Always leave a paragraph when emptied so the HTML field keeps its editor.
        const written = restoredImagesHTML(writtenHTML(host.current, { rich: media, opened: opened.current }), document);
        const html = editableHTML(written, document, { media }).html;
        emitted.current = containsHTML(html) ? html : `<p>${html}</p>`;
        refresh();
        onChange(emitted.current);
      }
    },
    restore: () => restoreSelection(host.current, saved.current),
  };
  // The menu's ⌘Z and ⇧⌘Z for a block placed whole; a step not taken here is the browser's.
  const emitRef = useRef(editor.emit);
  emitRef.current = editor.emit;
  useEffect(() => {
    const element = host.current;
    if (element === undefined) {
      return undefined;
    }
    const onStep = (event: Event) => {
      const step: unknown = event instanceof CustomEvent ? event.detail : undefined;
      if ((step === 'undo' || step === 'redo') && richHistoryOf(element)[step]()) {
        event.preventDefault();
        emitRef.current();
      }
    };
    element.addEventListener(RICH_HISTORY_EVENT, onStep);
    return () => element.removeEventListener(RICH_HISTORY_EVENT, onStep);
  });
  useSelectionTracking(editor, (next) => {
    setTable(host.current === undefined ? undefined : tableCaretIn(host.current));
    setFormat(next);
    setBubble((open) => bubbleFor(host.current, next, open));
    setPlus(host.current === undefined ? undefined : emptyBlockPlace(host.current));
  });
  const run = (action: RichTextAction): void => {
    const element = editor.restore();
    if (element === undefined || projection.restricted) {
      return;
    }
    if (action.kind === 'link') {
      setBubble(editBubble(element, readFormat(element)));
      return;
    }
    performAction(element, action);
    editor.emit();
    setFormat(readFormat(element));
  };
  const closeBubble = (): void => {
    setBubble(undefined);
    editor.restore();
  };
  // The latest writer, for work that ends after the render it began in.
  const emitLatest = () => emitRef.current();
  return { editor: { ...editor, emitLatest }, format, bubble, setBubble, counts, run, closeBubble, plus, table };
}

interface BodyProps extends Pick<Props, 'blocks' | 'body'> {
  readonly label: string;
  readonly projection: ReturnType<typeof editableHTML>;
  readonly editor: PastingEditor;
  readonly pasting: FieldPaste;
  readonly onAction: (action: RichTextAction) => void;
  /** A press in the text, which may be on an image. */
  readonly onPress: (target: EventTarget) => void;
  /** GFM task items: a press on an item's box ticks it. */
  readonly tasks: boolean;
}

function HtmlBody(props: BodyProps) {
  const translate = useTranslate();
  const { editor } = props;
  return (
    <>
      {props.projection.restricted && <div className="html-notice">{translate('ui.htmlField.restricted')}</div>}
      <div
        ref={(element) => {
          editor.host.current = element ?? undefined;
        }}
        className="html-content"
        role="textbox"
        aria-label={props.label}
        aria-multiline="true"
        aria-readonly={props.projection.restricted}
        data-placeholder={translate('ui.htmlField.placeholder')}
        contentEditable={!props.projection.restricted}
        suppressContentEditableWarning
        onFocus={() => {
          document.execCommand('defaultParagraphSeparator', false, 'p');
          props.pasting.use();
        }}
        onInput={(event) => {
          typedShortcut(editor, event.nativeEvent);
          editor.emit();
        }}
        onKeyDown={(event) => {
          if (props.blocks === 'insert' && (event.key === 'Backspace' || event.key === 'Delete')) {
            if (deleteBesideRichMedia(event.currentTarget, richHistoryOf(event.currentTarget), event.key)) {
              event.preventDefault();
              editor.emit();
              return;
            }
          }
          if (props.blocks === 'insert' && event.key === 'Enter' && !event.metaKey && !event.ctrlKey && !event.shiftKey) {
            if (leaveQuoteOnEnter(event.currentTarget, richHistoryOf(event.currentTarget))) {
              event.preventDefault();
              editor.emit();
              return;
            }
          }
          // Rich text a component holds: Enter starts a new block (the browser's own), ⌘/Ctrl Enter breaks the line
          // inside the block, as typing on the canvas does.
          if (props.blocks === 'insert' && event.key === 'Enter' && (MOD === '⌘' ? event.metaKey : event.ctrlKey)) {
            event.preventDefault();
            document.execCommand('insertLineBreak');
            editor.emit();
            return;
          }
          keyDown(editor, event, props.onAction);
        }}
        onMouseDown={(event) => {
          const task = props.tasks ? taskBoxAt(event.target ?? undefined, event.clientX) : undefined;
          if (task !== undefined) {
            // The box is not text: the caret stays where it was, and the tick is one edit.
            event.preventDefault();
            toggleTask(task);
            editor.emit();
          }
        }}
        onClick={(event) => {
          if (props.blocks === 'insert' && event.target instanceof Element && event.target.matches('img, video, hr')) {
            selectRichMedia(event.target);
          }
          if (!props.projection.restricted) {
            props.onPress(event.target);
          }
          followLink(event, { open: event.metaKey || event.ctrlKey });
        }}
        onBeforeInput={(event) => {
          if (props.blocks === 'insert') {
            keepTypingInBlocks(event.currentTarget, richHistoryOf(event.currentTarget));
          }
        }}
        onPaste={(event) => {
          event.preventDefault();
          if (!refusedPaste(editor, event.clipboardData, props.body, translate)) {
            paste(editor, event.clipboardData, props.pasting, translate);
          }
        }}
        onDrop={(event) => event.preventDefault()}
      />
    </>
  );
}

function HtmlFooter(props: { readonly words: number; readonly characters: number }) {
  const translate = useTranslate();
  return (
    <div className="html-footer" aria-hidden="true">
      <span className="html-footer-counts">
        {translate('ui.htmlField.words', { count: props.words })} · {translate('ui.htmlField.characters', { count: props.characters })}
      </span>
    </div>
  );
}

/** Where the `+` of an empty block sits, in the field's own coordinates. */
interface BlockPlace {
  readonly top: number;
  readonly height: number;
}

// The block the caret is in, when it holds nothing yet: the place to choose what it becomes. A block is a child of the
// editor, or a list item; a rule, an image or a video is content, not an empty block.
function emptyBlockPlace(host: HTMLElement): BlockPlace | undefined {
  const range = rangeIn(host);
  if (range === undefined || !range.collapsed) {
    return undefined;
  }
  // An editor with nothing in it yet: its first line is the empty block.
  if ((host.textContent ?? '').trim() === '' && host.querySelector('*:not(br)') === null) {
    const field = host.closest('.html-field') ?? host;
    const box = host.getBoundingClientRect();
    const style = getComputedStyle(host);
    const line = parseFloat(style.lineHeight) || 20;
    return { top: box.top - field.getBoundingClientRect().top + (parseFloat(style.paddingTop) || 0), height: line };
  }
  let node: Node | undefined = range.startContainer;
  for (let depth = 0; node !== undefined && node.parentNode !== host && depth < 64; depth++) {
    node = node.parentNode ?? undefined;
  }
  if (!(node instanceof HTMLElement) || node.parentNode !== host) {
    return undefined;
  }
  if ((node.textContent ?? '').trim() !== '' || node.querySelector('img, hr, video') !== null || ['HR', 'IMG', 'VIDEO'].includes(node.tagName)) {
    return undefined;
  }
  const field = host.closest('.html-field') ?? host;
  const box = node.getBoundingClientRect();
  return { top: box.top - field.getBoundingClientRect().top, height: box.height };
}

/** What the `+` menu chooses for an empty block; the dialog and the canvas each carry it out on their own text. */
export type BlockInsertChoice =
  | { readonly kind: 'block'; readonly block: Block }
  | { readonly kind: 'list'; readonly list: 'ul' | 'ol' }
  | { readonly kind: 'rule' }
  | { readonly kind: 'link' }
  | { readonly kind: 'media'; readonly media: 'image' | 'video' };

/** The `+` button's side, as `.html-block-plus` draws it (richText.css): what placing it is measured with. */
export const BLOCK_PLUS_PX = 24;

// The `+` and the menu it opens, in the order a writer reaches for them: the headings, then paragraph, quote, image,
// link and video, then the other common rich text blocks. Shared by the rich text dialog and the canvas.
export function BlockInsertButton(props: {
  readonly style?: CSSProperties;
  readonly onChoose: (choice: BlockInsertChoice) => void;
  /** The menu closed with nothing chosen. */
  readonly onDismiss?: () => void;
}) {
  const chose = useRef(false);
  const translate = useTranslate();
  const [anchor, setAnchor] = useState<HTMLElement>();
  const item = (id: string, label: string, choice: BlockInsertChoice): MenuEntry => {
    const onSelect = () => {
      chose.current = true;
      props.onChoose(choice);
    };
    return { kind: 'item', id, label, onSelect };
  };
  const close = () => {
    setAnchor(undefined);
    // After the choice, which the menu may report in either order.
    queueMicrotask(() => {
      if (!chose.current) {
        props.onDismiss?.();
      }
      chose.current = false;
    });
  };
  const entries: readonly MenuEntry[] = [
    ...(['h1', 'h2', 'h3', 'h4', 'h5', 'h6'] as const).map((tag, index) =>
      item(tag, translate('ui.htmlToolbar.heading', { level: index + 1 }), { kind: 'block', block: tag }),
    ),
    item('p', translate('ui.htmlToolbar.paragraph'), { kind: 'block', block: 'p' }),
    item('blockquote', translate('ui.htmlToolbar.quote'), { kind: 'block', block: 'blockquote' }),
    item('image', translate('ui.htmlField.image'), { kind: 'media', media: 'image' }),
    item('link', translate('ui.htmlToolbar.link'), { kind: 'link' }),
    item('video', translate('ui.htmlField.video'), { kind: 'media', media: 'video' }),
    { kind: 'divider', id: 'more' },
    item('ul', translate('ui.htmlToolbar.bulletedList'), { kind: 'list', list: 'ul' }),
    item('ol', translate('ui.htmlToolbar.numberedList'), { kind: 'list', list: 'ol' }),
    item('hr', translate('ui.htmlToolbar.divider'), { kind: 'rule' }),
    item('pre', translate('ui.htmlToolbar.codeBlock'), { kind: 'block', block: 'pre' }),
  ];
  return (
    <>
      {/* No tip over the open menu: it names the button, and the menu is already saying what it does. */}
      <TipAnchor text={anchor === undefined ? translate('ui.htmlField.insertBlock') : undefined}>
        <button
          type="button"
          className="html-block-plus"
          style={props.style}
          aria-label={translate('ui.htmlField.insertBlock')}
          aria-haspopup="menu"
          aria-expanded={anchor !== undefined}
          // The caret stays in the empty block: the menu's choice acts on it.
          onMouseDown={(event) => event.preventDefault()}
          onClick={(event) => setAnchor(anchor === undefined ? event.currentTarget : undefined)}
        >
          <PlusIcon size={16} />
        </button>
      </TipAnchor>
      <Menu open={anchor !== undefined} anchor={anchor} entries={entries} label={translate('ui.htmlField.insertBlock')} onClose={close} />
    </>
  );
}

/**
 * An image or a video from the asset picker (the Assets panel over the page, or an app that answers picks), handed
 * over as the address the markup uses; a hosted file comes as its public URL.
 */
export function pickMedia(media: 'image' | 'video', insert: (address: string) => void): void {
  void chooseAsset(
    { mediaKind: media, current: '', presentation: 'overlay', onPick: (rel: string) => insert(assetValueFor(rel)), onPickURL: insert },
    { bypass: false, target: undefined },
  );
}

// The dialog's `+`: beside the empty block the caret is in. An image or a video comes from the asset picker, or from
// the address typed in the field that opens with it; a link asks for its address as the toolbar's link does.
function BlockInsert(props: { readonly editor: Editor; readonly place: BlockPlace | undefined; readonly onAction: (action: RichTextAction) => void }) {
  const [media, setMedia] = useState<{ readonly kind: 'image' | 'video'; readonly place: LinkBubblePlace }>();
  const { editor, place, onAction } = props;
  const insertMedia = (kind: 'image' | 'video', address: string) => {
    const element = editor.restore();
    setMedia(undefined);
    if (element !== undefined) {
      insertBlock(element, richElement(element.ownerDocument, kind === 'image' ? 'img' : 'video', address));
      editor.emit();
      // The asset picker takes focus with it as it closes: the field gets it back once it has gone, so typing goes on
      // and ⌘Z is the field's.
      setTimeout(() => editor.restore(), 0);
    }
  };
  const choose = (choice: BlockInsertChoice) => {
    switch (choice.kind) {
      case 'media':
        editor.restore();
        setMedia({ kind: choice.media, place: { top: (place?.top ?? 0) + (place?.height ?? 0) + 6, left: 12 } });
        pickMedia(choice.media, (address) => insertMedia(choice.media, address));
        return;
      case 'list': {
        // A list of its own, beside the line it replaces: the browser's command would nest it in that paragraph.
        const element = editor.restore();
        if (element !== undefined) {
          insertBlock(element, richElement(element.ownerDocument, choice.list));
          editor.emit();
        }
        return;
      }
      case 'block':
      case 'rule':
      case 'link':
        onAction(choice);
        return;
      default: {
        const exhaustive: never = choice;
        return exhaustive;
      }
    }
  };
  return (
    <>
      {place !== undefined && <BlockInsertButton style={{ top: place.top + Math.max(0, Math.floor((place.height - BLOCK_PLUS_PX) / 2)) }} onChoose={choose} />}
      {media && (
        <HtmlLinkEditor
          bubble={{ kind: 'edit', href: '', place: media.place }}
          onEdit={() => {}}
          onApply={(address) => insertMedia(media.kind, address)}
          onRemove={() => setMedia(undefined)}
          onClose={() => {
            setMedia(undefined);
            editor.restore();
          }}
        />
      )}
    </>
  );
}

// Keeps the saved selection and the toolbar's state in step with the caret.
function useSelectionTracking(editor: Editor, onFormat: (format: FormatState) => void): void {
  const latest = useRef(onFormat);
  latest.current = onFormat;
  const { host, saved } = editor;
  useEffect(() => {
    const track = (): void => {
      const element = host.current;
      const range = element === undefined ? undefined : rangeIn(element);
      if (element !== undefined && range !== undefined) {
        saved.current = range.cloneRange();
        latest.current(readFormat(element));
      }
    };
    document.addEventListener('selectionchange', track);
    return () => document.removeEventListener('selectionchange', track);
  }, [host, saved]);
}

function keyDown(editor: Editor, event: KeyboardEvent<HTMLDivElement>, onAction: (action: RichTextAction) => void): void {
  const element = editor.host.current;
  if (element === undefined) {
    return;
  }
  const mod = MOD === '⌘' ? event.metaKey : event.ctrlKey;
  // ⌘Z over a block placed whole, which the browser's own history does not know; every other undo is the browser's.
  if (mod && !event.altKey && event.key.toLowerCase() === 'z' && richHistoryOf(element)[event.shiftKey ? 'redo' : 'undo']()) {
    event.preventDefault();
    editor.emit();
    return;
  }
  if (mod && event.shiftKey && event.code === 'KeyV') {
    const { plainPaste } = editor;
    plainPaste.current = true;
    return;
  }
  const action = shortcutAction({
    key: event.key,
    code: event.code,
    mod,
    shift: event.shiftKey,
    alt: event.altKey,
  });
  if (action !== undefined) {
    event.preventDefault();
    onAction(action);
    return;
  }
  const format = readFormat(element);
  if (event.key === 'Tab' && format.list !== undefined) {
    // In a list, Tab nests the item and ⇧Tab brings it back out.
    event.preventDefault();
    document.execCommand(event.shiftKey ? 'outdent' : 'indent');
    editor.emit();
    return;
  }
  if (event.key === 'Backspace' && format.block !== 'p' && lineBeforeCaret(element) === '') {
    // Backspace at the start of a heading, quote or code block makes it a paragraph again.
    event.preventDefault();
    performAction(element, { kind: 'block', block: format.block });
    editor.emit();
  }
}

// Markdown typed as text: a line's prefix and a space, or a closed `**run**`.
function typedShortcut(editor: Editor, event: Event): void {
  const element = editor.host.current;
  if (element === undefined || !(event instanceof InputEvent)) {
    return;
  }
  if (event.inputType !== 'insertText' || event.data === null || inCode(element)) {
    return;
  }
  if ((event.data === ' ' || event.data === '-') && inParagraph(element)) {
    const shortcut = blockShortcut(lineBeforeCaret(element) ?? '');
    if (shortcut !== undefined) {
      applyBlockShortcut(element, shortcut);
      return;
    }
  }
  if ('*_`~'.includes(event.data)) {
    const range = rangeIn(element);
    const node = range?.startContainer;
    if (range !== undefined && node instanceof Text) {
      const shortcut = inlineShortcut(node.data.slice(0, range.startOffset));
      if (shortcut !== undefined) {
        applyInlineShortcut(element, shortcut);
      }
    }
  }
}

// A paste: a link over selected text links it; HTML, Markdown and images come in cleaned (richPaste.ts); code takes the
// words alone, as a ⇧⌘V paste does. The words are written at once, the images once they are in the project.
// A paste into a Markdown body that brings a construct its format cannot hold (a component into a `.md`, a comment
// into an `.mdx`) is refused whole, with a toast that says why: a part of it would be dropped or break the build.
// Inside a code block everything is text, so nothing there is refused.
function refusedPaste(editor: Editor, data: DataTransfer, body: RichBody | undefined, translate: Translator): boolean {
  const element = editor.host.current;
  if (body === undefined || element === undefined || inCode(element)) {
    return false;
  }
  const refused = refusedConstruct(clipboardContent(data).text, body.capabilities);
  if (refused === undefined) {
    return false;
  }
  reportActionToast(translate(REFUSAL_MESSAGES[refused]), 'warning', []);
  return true;
}

const REFUSAL_MESSAGES: { readonly [construct in RefusedConstruct]: MessageKey } = {
  html: 'ui.richFormat.refusedHtml',
  htmlComment: 'ui.richFormat.refusedComment',
  esm: 'ui.richFormat.refusedEsm',
  component: 'ui.richFormat.refusedComponent',
  expression: 'ui.richFormat.refusedExpression',
};

function paste(editor: PastingEditor, data: DataTransfer, pasting: FieldPaste, translate: Translator): void {
  const element = editor.host.current;
  const { plainPaste } = editor;
  const plain = plainPaste.current;
  plainPaste.current = false;
  if (element === undefined) {
    return;
  }
  const clipboard = clipboardContent(data);
  const range = rangeIn(element);
  const text = clipboard.text;
  // A bare domain over selected words links them too.
  const address = /^\S+$/.test(text.trim()) ? linkAddress(text) : undefined;
  let outcome: RichPasteOutcome | undefined;
  if (!plain && address !== undefined && range !== undefined && !range.collapsed && !inCode(element)) {
    applyLink(element, address);
  } else {
    outcome = pasteRichText({ host: element, history: richHistoryOf(element), kind: 'rich', ...pasteSurface(pasting) }, { clipboard, plain });
  }
  // The placeholders are taken hold of now: an undo takes them out of the text, and a redo puts the same ones back.
  const pending = outcome?.pending ?? [];
  const placed = new Map(pending.map(({ token }) => [token, pendingImageElement(element, token)]));
  editor.emit();
  if (outcome !== undefined && (pending.length > 0 || outcome.dropped > 0)) {
    const live = pasting.session(element);
    void bringPastedImages({
      pasting,
      prepare: (from) => preparePastedImages(pending, clipboard.files, from),
      dropped: outcome.dropped,
      elements: placed,
      settle: settlePendingImage,
      live: () => live() && editor.host.current === element,
      // Only an image the text still holds changes what is written.
      changed: () => {
        if (Array.from(placed.values()).some((image) => image !== undefined && element.contains(image))) {
          editor.emitLatest();
        }
      },
      translate,
    });
  }
}

// A link in the text is not followed on a click, which places the caret in it;
// ⌘-click opens it, as in other editors.
function followLink(event: { readonly target: EventTarget; preventDefault(): void }, options: { readonly open: boolean }): void {
  const link = event.target instanceof Element ? event.target.closest('a') : undefined;
  if (link === null || link === undefined) {
    return;
  }
  event.preventDefault();
  const href = link.getAttribute('href') ?? '';
  if (options.open && /^(?:https?:|mailto:|tel:)/i.test(href)) {
    window.open(href, '_blank', 'noopener,noreferrer');
  }
}

function linkEdit(editor: Editor, edit: (element: HTMLElement) => void, done: () => void): void {
  const element = editor.restore();
  if (element !== undefined) {
    edit(element);
    editor.emit();
  }
  done();
}

// The bubble the caret calls for: a link's address under it, kept while editing.
function bubbleFor(element: HTMLElement | undefined, format: FormatState, open: LinkBubble | undefined): LinkBubble | undefined {
  if (open?.kind === 'edit') {
    return open;
  }
  if (element === undefined || format.link === undefined) {
    return undefined;
  }
  const href = format.link.getAttribute('href') ?? '';
  return { kind: 'view', href, place: placeUnder(element, format.link.getBoundingClientRect()) };
}

function editBubble(element: HTMLElement, format: FormatState): LinkBubble {
  const href = format.link?.getAttribute('href') ?? '';
  const rect = (format.link ?? rangeIn(element))?.getBoundingClientRect();
  return { kind: 'edit', href, place: placeUnder(element, rect) };
}

// Under the text it is about, kept inside the field.
function placeUnder(element: HTMLElement, rect: DOMRect | undefined): LinkBubblePlace {
  const field = element.closest('.html-field') ?? element;
  const box = field.getBoundingClientRect();
  if (rect === undefined || rect.height === 0) {
    return { top: element.offsetTop + 32, left: 12 };
  }
  const left = Math.min(Math.max(rect.left - box.left, 8), Math.max(box.width - 320, 8));
  return { top: rect.bottom - box.top + 6, left };
}

function restoreSelection(element: HTMLDivElement | undefined, range: Range | undefined): HTMLDivElement | undefined {
  if (element === undefined) {
    return undefined;
  }
  element.focus();
  if (range !== undefined && element.contains(range.commonAncestorContainer)) {
    const selection = window.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
  }
  return element;
}

// What the field writes: valid HTML, and in rich text without the empty paragraph kept open at its end.
function writtenHTML(host: HTMLElement, options: { readonly rich: boolean; readonly opened: string }): string {
  const copy = host.ownerDocument.createElement('div');
  copy.innerHTML = host.innerHTML;
  Array.from(copy.children)
    .filter(isSpareRichLine)
    .forEach((line) => line.remove());
  copy.querySelectorAll('[data-avb-line]').forEach((line) => line.removeAttribute('data-avb-line'));
  // An image still on its way, or one that could not be brought in, is never written.
  withoutPendingImages(copy);
  tidyRichContent(copy);
  if (options.rich) {
    withoutTypingResidue(copy, options.opened);
  }
  return options.rich ? withoutTrailingEmptyBlocks(copy.innerHTML) : copy.innerHTML;
}

// The footer's counts: the prose's words, not the source of a block shown as written (an MDX component, an import).
function fieldCounts(host: HTMLElement): TextCounts {
  const shown = (element: HTMLElement): string => element.innerText ?? element.textContent ?? '';
  const source = Array.from(host.querySelectorAll<HTMLElement>(`.${KEPT_CLASS}`), (block) => textCounts(shown(block)));
  return proseCounts(textCounts(shown(host)), source);
}

// An empty editor shows its placeholder; a rule or a list is content, not empty.
function markEmpty(element: HTMLElement): void {
  const empty = (element.textContent ?? '').trim() === '' && !element.querySelector('hr, img, li, table');
  element.dataset['empty'] = String(empty);
}
