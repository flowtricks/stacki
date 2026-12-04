// What a paste is once it has been read: a small tree of the only things the rich text editors write. Everything the
// clipboard holds is read into this tree (pasteRead.ts) and written out of it again (pasteWrite.ts), so what reaches an
// editor is built from nothing: no tag, attribute, class or style of the source can come along, only what a node here
// can say. That is the allowlist.

/**
 * The fixed bounds of a paste. None of them caps what was copied (AGENTS.md rule 11): a paste of any size is read and
 * written whole, and every walk over it is bounded by its own size (its characters, its nodes). Each bound here is one
 * the outside world sets, with its reason.
 */
export const PASTE_LIMITS = {
  /**
   * How deep the source is read as structure. Chromium's HTML parser, which DOMParser uses, nests no element deeper than
   * 512 (Blink's kMaximumHTMLParserDOMTreeDepth): it places anything deeper beside its parent. So in the app this is
   * never reached; a parser without that bound (a test's JSDOM) has deeper content read as its words, every one kept.
   * The reader and the writer recurse once a level, so this is also what bounds their stacks.
   */
  sourceDepthMax: 512,
  /** Word's list levels, `mso-list: l0 level1` to `level9`: its format has no tenth. */
  wordListLevelsMax: 9,
  /** How deep the paste tree goes: the source's depth, and Word's list levels gathered inside one of its lines. */
  treeDepthMax: 512 + 9,
  /** HTML's own bound on a merged cell's columns: a browser reads a larger `colspan` as 1000. */
  columnSpanMax: 1_000,
  /** HTML's own bound on a merged cell's rows: a browser reads a larger `rowspan` as 65534. */
  rowSpanMax: 65_534,
  /** The longest address Chromium opens (url::kMaxURLChars, 2 MiB): a longer link or image address leads nowhere. */
  addressCharsMax: 2 * 1024 * 1024,
} as const satisfies Record<string, number>;

/** The marks text may carry, in the order they nest when written: the first is outermost. */
export const PASTE_MARKS = ['strong', 'em', 's', 'u', 'sup', 'sub', 'code'] as const;
export type PasteMark = (typeof PASTE_MARKS)[number];

/** Where an image's bytes are, as the clipboard gave it. Nothing here is ever a file on this computer. */
export type PasteImageSource =
  /** Bytes the markup carries (`data:image/png;base64,…`), or a Word picture read out of the clipboard's RTF. */
  | { readonly kind: 'data'; readonly base64: string }
  /** An image file the clipboard holds (a screenshot, a copied picture). */
  | { readonly kind: 'file'; readonly index: number }
  /** A hosted image, fetched by the editor's host over https. */
  | { readonly kind: 'remote'; readonly url: string }
  /** An address that may name an image the project already holds; kept only when the editor knows it does. */
  | { readonly kind: 'address'; readonly address: string }
  /** An image that cannot be brought in: a file on this computer, an SVG, an address of another scheme. */
  | { readonly kind: 'refused' };

export interface PasteImage {
  readonly alt: string;
  readonly source: PasteImageSource;
  /** The size the source showed it at, for the placeholder; 0 when it did not say. */
  readonly width: number;
  readonly height: number;
}

export type PasteInline =
  | { readonly kind: 'text'; readonly text: string; readonly marks: readonly PasteMark[]; readonly href: string | undefined }
  | { readonly kind: 'break' }
  | { readonly kind: 'image'; readonly image: PasteImage; readonly href: string | undefined };

export interface PasteItem {
  readonly blocks: readonly PasteBlock[];
  /** A task list item's box; undefined for every other item. */
  readonly task: 'open' | 'done' | undefined;
}

export type PasteAlign = 'left' | 'center' | 'right' | undefined;

export interface PasteCell {
  readonly blocks: readonly PasteBlock[];
  readonly header: boolean;
  readonly columns: number;
  readonly rows: number;
  readonly align: PasteAlign;
}

export type PasteBlock =
  | { readonly kind: 'paragraph'; readonly content: readonly PasteInline[] }
  | { readonly kind: 'heading'; readonly level: 1 | 2 | 3 | 4 | 5 | 6; readonly content: readonly PasteInline[] }
  | { readonly kind: 'list'; readonly ordered: boolean; readonly start: number; readonly items: readonly PasteItem[] }
  | { readonly kind: 'quote'; readonly blocks: readonly PasteBlock[] }
  | { readonly kind: 'code'; readonly text: string; readonly language: string | undefined }
  | { readonly kind: 'rule' }
  | { readonly kind: 'table'; readonly rows: readonly (readonly PasteCell[])[]; readonly caption: readonly PasteInline[] };

/** A link that may be written: a web, mail or phone address, or one inside the site. */
export function safePasteLink(value: string): boolean {
  const text = value.trim();
  if (/[\u0000-\u0020\u007f]/.test(text)) {
    return false;
  }
  return /^(?:https?:\/\/|mailto:|tel:|#|\/|\.\.?\/)/i.test(text);
}
