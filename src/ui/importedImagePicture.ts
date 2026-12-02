// Which project file may be drawn as the small picture of an image import, and under what limits. Pure, so the
// rules are tested without a renderer (importedImage.tsx draws what these allow).
//
// Why these limits: a picker row is a few pixels wide, so a picture is worth drawing only when it is cheap. A file
// over IMPORT_PICTURE_BYTES_MAX is skipped (its row keeps the image icon) because reading it would cost more than the
// row is worth; only IMPORT_PICTURE_ROWS_MAX rows ask at all, so a file with hundreds of imports never queues hundreds
// of reads. The picture is only ever a file the project's own asset listing returned, found through the safe path
// resolver (resolveAssetImport): no arbitrary path and no network address is ever drawn.

import { assert } from '../../shared/core/assert';
import type { WireAssetEntry } from '../../shared/ipc/ipcResults';

/** The largest file drawn as a row's picture: 4 MiB. */
export const IMPORT_PICTURE_BYTES_MAX = 4 * 1024 * 1024;

/** The most rows (or chips) that draw a picture at once; the rest keep the icon. */
export const IMPORT_PICTURE_ROWS_MAX = 24;

/** Formats the picture may be. SVG is drawn only as an image, never inlined; AVIF falls back to the icon when it cannot be decoded. */
export const IMPORT_PICTURE_EXTENSION = /\.(?:png|jpe?g|gif|webp|avif|svg|bmp)$/i;

export type FileEntry = Extract<WireAssetEntry, { readonly isDir: false }>;

/** The key the Assets panel's small copies are cached under, so a copy made there is found here. */
export function importPictureKey(entry: FileEntry): string {
  return `${entry.abs}\u0000${entry.size}\u0000${entry.modifiedMs ?? ''}`;
}

/** The file `rel` names among `entries`, when it is one a row may draw; undefined for a missing, large or non-image file. */
export function pictureEntryOf(entries: readonly WireAssetEntry[] | undefined, rel: string | undefined): FileEntry | undefined {
  if (entries === undefined || rel === undefined || rel === '') {
    return undefined;
  }
  const found = entries.find((entry) => entry.rel === rel);
  if (found === undefined || found.isDir) {
    return undefined;
  }
  if (!IMPORT_PICTURE_EXTENSION.test(found.name)) {
    return undefined;
  }
  if (found.size > IMPORT_PICTURE_BYTES_MAX) {
    return undefined;
  }
  assert(found.size >= 0, 'pictureEntryOf: a file has a size');
  return found;
}

/** Whether row number `index` (from 0) may draw a picture. */
export function rowMayDrawPicture(index: number): boolean {
  assert(Number.isSafeInteger(index), 'rowMayDrawPicture: an index is a whole number');
  return index >= 0 && index < IMPORT_PICTURE_ROWS_MAX;
}
