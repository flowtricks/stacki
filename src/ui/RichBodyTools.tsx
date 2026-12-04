// What a Markdown body's rich text editor draws over its text, never in it: each code block's language picker, each
// HTML block's preview while the caret is elsewhere, and a heading's id with a copy-link button while it is hovered.
// The body is a contentEditable whose HTML is the document (markdownWrite.ts), so all of this lives in a layer beside
// it, laid over the text box and clipped to it, and placed again whenever the text moves (typing, scrolling, resizing).
// Syntax colours are painted on the text itself without changing it (richCodePaint.ts).
import { useEffect, useMemo, useRef, useState, type CSSProperties, type MutableRefObject } from 'react';
import { assert } from '../../shared/core/assert';
import { HTML_BLOCK_CLASS, KEPT_CLASS } from '../../shared/page/markdownRead';
import { useTranslate } from '../lib/i18n/useTranslate';
import Dropdown from './Dropdown';
import { reportActionToast } from './errorNotices';
import { customHeading, headingIds, HEADING_SLUG_LIMITS, type HeadingId } from './headingSlug';
import { blockLanguage, codeLanguageChoices, languageIdOf, PLAIN_LANGUAGE, setBlockLanguage } from './richCodeLanguages';
import { blockText, paintCodeBlocks, unpaintCodeBlocks } from './richCodePaint';
import type { RichCapabilities } from './richTextFormat';
import { CopyLinkIcon } from './richTextIcons';

export const RICH_BODY_LIMITS = {
  /** The most code and HTML blocks given a picker or a preview; later ones show their text only. */
  blocksMax: 100,
} as const;

/** What a Markdown body adds to the rich text editor: what its format holds, and the page it is, for links. */
export interface RichBody {
  readonly capabilities: RichCapabilities;
  /** The address of the page the entry renders, when known: a heading's copied link is then this address and `#id`. */
  readonly pageURL?: string | undefined;
}

interface Box {
  readonly top: number;
  readonly left: number;
  readonly width: number;
  readonly height: number;
}

interface Layout {
  /** The text box, in the field's coordinates: the layer's own box. */
  readonly frame: Box;
  readonly code: readonly { readonly block: HTMLElement; readonly box: Box; readonly language: string }[];
  readonly previews: readonly { readonly block: HTMLElement; readonly box: Box; readonly html: string }[];
}

const NO_LAYOUT: Layout = { frame: { top: 0, left: 0, width: 0, height: 0 }, code: [], previews: [] };

export function RichBodyTools(props: {
  readonly host: MutableRefObject<HTMLDivElement | undefined>;
  readonly body: RichBody;
  /** Whether the text can be edited; a locked field shows previews and ids but no picker. */
  readonly editable: boolean;
  /** The text changed here (a language was chosen): the field writes it. */
  readonly onEdit: () => void;
}) {
  const { host, body, editable, onEdit } = props;
  const [layout, setLayout] = useState<Layout>(NO_LAYOUT);
  const [heading, setHeading] = useState<{ readonly element: HTMLElement; readonly box: Box; readonly id: HeadingId }>();
  const customIds = body.capabilities.features.has('customHeadingId');
  useLayoutTracking(host, setLayout);
  useHeadingHover(host, { customIds }, setHeading);
  return (
    <div className="rich-body-layer" style={boxStyle(layout.frame)}>
      {editable &&
        layout.code.map((entry, index) => (
          // The block moves the picker; the language it was given changes what the picker shows. A change is written
          // by the field, and the attribute it sets places the picker again (useLayoutTracking's observer).
          <CodeLanguagePicker key={index} block={entry.block} box={entry.box} language={entry.language} onChange={onEdit} />
        ))}
      {layout.previews.map((entry, index) => (
        <HtmlPreview key={index} block={entry.block} box={entry.box} html={entry.html} />
      ))}
      {heading !== undefined && <HeadingLink box={heading.box} id={heading.id} pageURL={body.pageURL} onLeave={() => setHeading(undefined)} />}
    </div>
  );
}

function boxStyle(box: Box): CSSProperties {
  return { top: box.top, left: box.left, width: box.width, height: box.height };
}

// ---------------------------------------------------------------------------
// Placing: the layer follows the text box, and its tools follow their blocks.
// ---------------------------------------------------------------------------

function useLayoutTracking(host: MutableRefObject<HTMLDivElement | undefined>, setLayout: (layout: Layout) => void): void {
  useEffect(() => {
    const element = host.current;
    if (element === undefined) {
      return undefined;
    }
    let frame = 0;
    const schedule = (): void => {
      if (frame === 0) {
        frame = requestAnimationFrame(() => {
          frame = 0;
          paintCodeBlocks(element);
          setLayout(measure(element));
        });
      }
    };
    schedule();
    const resize = new ResizeObserver(schedule);
    resize.observe(element);
    // Text replaced from outside (another value, an undo) moves the blocks without an input event.
    const mutations = new MutationObserver(schedule);
    mutations.observe(element, { childList: true, subtree: true, characterData: true, attributes: true });
    element.addEventListener('scroll', schedule);
    element.ownerDocument.addEventListener('selectionchange', schedule);
    return () => {
      cancelAnimationFrame(frame);
      resize.disconnect();
      mutations.disconnect();
      element.removeEventListener('scroll', schedule);
      element.ownerDocument.removeEventListener('selectionchange', schedule);
      unpaintCodeBlocks(element);
    };
  }, [host, setLayout]);
}

function measure(host: HTMLElement): Layout {
  const field = host.closest('.html-field') ?? host;
  const fieldBox = field.getBoundingClientRect();
  const hostBox = host.getBoundingClientRect();
  const frame: Box = { top: hostBox.top - fieldBox.top, left: hostBox.left - fieldBox.left, width: host.clientWidth, height: host.clientHeight };
  const within = (element: Element): Box => {
    const box = element.getBoundingClientRect();
    return { top: box.top - hostBox.top, left: box.left - hostBox.left, width: box.width, height: box.height };
  };
  const caret = caretBlock(host);
  const code: { block: HTMLElement; box: Box; language: string }[] = [];
  const previews: { block: HTMLElement; box: Box; html: string }[] = [];
  const blocks = [...host.querySelectorAll<HTMLElement>(`pre:not(.${KEPT_CLASS})`)].slice(0, RICH_BODY_LIMITS.blocksMax);
  for (const block of blocks) {
    if (!block.classList.contains(HTML_BLOCK_CLASS)) {
      code.push({ block, box: within(block), language: blockLanguage(block) });
    } else if (block !== caret) {
      previews.push({ block, box: within(block), html: blockText(block) });
    }
  }
  assert(code.length + previews.length <= blocks.length, 'Each block has at most one tool');
  return { frame, code, previews };
}

// The top-level block the caret is in, if any.
function caretBlock(host: HTMLElement): Element | undefined {
  const selection = host.ownerDocument.getSelection();
  const node = selection !== null && selection.rangeCount > 0 ? selection.getRangeAt(0).startContainer : undefined;
  if (node === undefined || !host.contains(node)) {
    return undefined;
  }
  const element = node instanceof Element ? node : node.parentElement;
  const block = element?.closest('pre');
  return block !== null && block !== undefined && host.contains(block) ? block : undefined;
}

// ---------------------------------------------------------------------------
// Code blocks: the language picker.
// ---------------------------------------------------------------------------

function CodeLanguagePicker(props: { readonly block: HTMLElement; readonly box: Box; readonly language: string; readonly onChange: () => void }) {
  const translate = useTranslate();
  const plain = translate('ui.richCode.plain');
  const options = useMemo(() => codeLanguageChoices(props.language, plain).map((choice) => ({ ...choice })), [props.language, plain]);
  const value = props.language === PLAIN_LANGUAGE ? PLAIN_LANGUAGE : languageIdOf(props.language);
  return (
    <div className="rich-code-language" style={{ top: props.box.top + 4, left: props.box.left + props.box.width - 4 }}>
      <Dropdown
        className="rich-code-language-picker"
        ariaLabel={translate('ui.richCode.language')}
        value={value}
        options={options}
        searchable
        searchPlaceholder={translate('ui.richCode.search')}
        menuWidthMin={220}
        livePreview={false}
        onChange={(language) => {
          if (props.block.isConnected && setBlockLanguage(props.block, language)) {
            props.onChange();
          }
        }}
      />
    </div>
  );
}

// ---------------------------------------------------------------------------
// HTML blocks: the preview over the code while the caret is elsewhere.
// ---------------------------------------------------------------------------

// The preview is the block's HTML in a sandboxed frame: no script runs, nothing it styles reaches the app, and the
// app's styles do not reach it. A press on it puts the caret in the code, which takes the preview away.
function HtmlPreview(props: { readonly block: HTMLElement; readonly box: Box; readonly html: string }) {
  const translate = useTranslate();
  const document = useMemo(() => previewDocument(props.html), [props.html]);
  return (
    <button
      type="button"
      className="rich-html-preview"
      style={boxStyle(props.box)}
      aria-label={translate('ui.richHtml.edit')}
      data-tooltip={translate('ui.richHtml.edit')}
      onMouseDown={(event) => {
        event.preventDefault();
        editBlock(props.block);
      }}
    >
      <iframe title={translate('ui.richHtml.preview')} sandbox="" srcDoc={document} tabIndex={-1} />
    </button>
  );
}

/** The frame's document: the block's HTML on the editor's own text colour and face, with nothing else. */
export function previewDocument(html: string): string {
  const style =
    'html{color-scheme:dark}body{margin:0;padding:10px 14px;font:14px/1.5 system-ui,sans-serif;color:#e6e6e6;overflow-wrap:anywhere}img{max-width:100%}';
  return `<!doctype html><meta charset="utf-8"><style>${style}</style>${html}`;
}

function editBlock(block: HTMLElement): void {
  const host = block.closest<HTMLElement>('[contenteditable="true"]');
  host?.focus();
  const range = block.ownerDocument.createRange();
  range.selectNodeContents(block);
  range.collapse(false);
  const selection = block.ownerDocument.getSelection();
  selection?.removeAllRanges();
  selection?.addRange(range);
}

// ---------------------------------------------------------------------------
// Headings: the id Astro gives the hovered one, and a button that copies a link to it.
// ---------------------------------------------------------------------------

const HEADINGS = 'h1, h2, h3, h4, h5, h6';

/** Every heading of the body with the id Astro gives it, in document order. */
export function headingIdsIn(host: HTMLElement, options: { readonly customIds: boolean }): ReadonlyMap<Element, HeadingId> {
  const headings = [...host.querySelectorAll(HEADINGS)].filter((element) => element.closest('pre') === null).slice(0, HEADING_SLUG_LIMITS.headingsMax);
  const sources = headings.map((element) => {
    const text = element.textContent ?? '';
    return options.customIds ? customHeading(text) : { text, custom: undefined };
  });
  const ids = headingIds(sources);
  return new Map(headings.map((element, index) => [element, ids[index] ?? { id: '', custom: false }]));
}

function useHeadingHover(
  host: MutableRefObject<HTMLDivElement | undefined>,
  options: { readonly customIds: boolean },
  setHeading: (heading: { readonly element: HTMLElement; readonly box: Box; readonly id: HeadingId } | undefined) => void,
): void {
  const latest = useRef(options.customIds);
  latest.current = options.customIds;
  useEffect(() => {
    const element = host.current;
    if (element === undefined) {
      return undefined;
    }
    const onMove = (event: MouseEvent): void => {
      const target = event.target instanceof Element ? (event.target.closest<HTMLElement>(HEADINGS) ?? undefined) : undefined;
      if (target === undefined || !element.contains(target) || target.closest('pre') !== null) {
        setHeading(undefined);
        return;
      }
      const id = headingIdsIn(element, { customIds: latest.current }).get(target);
      const hostBox = element.getBoundingClientRect();
      const box = target.getBoundingClientRect();
      setHeading(
        id === undefined || id.id === ''
          ? undefined
          : { element: target, id, box: { top: box.top - hostBox.top, left: box.left - hostBox.left, width: box.width, height: box.height } },
      );
    };
    const onScroll = (): void => setHeading(undefined);
    // Leaving the text for the heading's own button keeps it; leaving for anywhere else takes it away.
    const onLeave = (event: MouseEvent): void => {
      const to = event.relatedTarget instanceof Element ? (event.relatedTarget.closest('.rich-heading-link') ?? undefined) : undefined;
      if (to === undefined) {
        setHeading(undefined);
      }
    };
    element.addEventListener('mousemove', onMove);
    element.addEventListener('mouseleave', onLeave);
    element.addEventListener('scroll', onScroll);
    return () => {
      element.removeEventListener('mousemove', onMove);
      element.removeEventListener('mouseleave', onLeave);
      element.removeEventListener('scroll', onScroll);
    };
  }, [host, setHeading]);
}

/** The link a heading's button copies: the page's address and `#id`, or `#id` alone where the page is not known. */
export function headingLink(id: string, pageURL: string | undefined): string {
  assert(id !== '', 'A heading link names an id');
  const base = pageURL === undefined ? '' : pageURL.replace(/#.*$/, '');
  return `${base}#${id}`;
}

function HeadingLink(props: { readonly box: Box; readonly id: HeadingId; readonly pageURL: string | undefined; readonly onLeave: () => void }) {
  const translate = useTranslate();
  const label = translate(props.id.custom ? 'ui.richHeading.copyCustom' : 'ui.richHeading.copyLink');
  return (
    <button
      type="button"
      className="rich-heading-link"
      style={{ top: props.box.top + Math.max(0, props.box.height / 2 - 12), right: 8 }}
      aria-label={label}
      data-tooltip={label}
      // Off the button it goes; back over its heading, the text's own hover shows it again.
      onMouseLeave={props.onLeave}
      onMouseDown={(event) => event.preventDefault()}
      onClick={() => {
        const link = headingLink(props.id.id, props.pageURL);
        void navigator.clipboard.writeText(link).then(
          () => reportActionToast(translate('ui.richHeading.copied', { link }), 'success', []),
          () => reportActionToast(translate('ui.richHeading.copyFailed'), 'error', []),
        );
      }}
    >
      <span className="rich-heading-id">#{props.id.id}</span>
      <CopyLinkIcon size={12} />
    </button>
  );
}
