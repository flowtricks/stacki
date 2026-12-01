// What a paste is once it has been read: a small tree of the only things the rich text editors write. Everything the
// clipboard holds is read into this tree (pasteRead.ts) and written out of it again (pasteWrite.ts), so what reaches an
// editor is built from nothing: no tag, attribute, class or style of the source can come along, only what a node here
// can say. That is the allowlist.

export const PASTE_LIMITS = {
  /** The longest HTML read, a document's data: images included. Longer pastes come in as plain text. */
  htmlCharsMax: 64_000_000,
  /** The longest plain text read. */
  textCharsMax: 4_000_000,
  /** Elements and text nodes read from one paste. */
  nodesMax: 100_000,
  /** How deep the source may nest before the rest of a branch is read as its words. */
  depthMax: 48,
  /** How deep the tree a paste is read into goes: the source's bound, and the lists Word's lines are gathered into. */
  treeDepthMax: 64,
  /** How deep lists and quotes nest in what is written. */
  nestingMax: 8,
  /** Cells in one table, merged cells counted once for each place they cover. */
  tableCellsMax: 5_000,
  /** Places in a Markdown table's grid, rows times columns; a table needing more is written as lines. */
  tableGridMax: 20_000,
  /** The most rows or columns one merged cell covers. */
  spanMax: 100,
  /** Images one paste brings in; the rest are reported as not brought in. */
  imagesMax: 30,
  /** The longest alt text kept. */
  altCharsMax: 1_000,
  /** The longest address kept (a link, or an image's address). */
  addressCharsMax: 4_096,
  /** The longest RTF searched for a Word document's pictures. */
  rtfCharsMax: 100_000_000,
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
