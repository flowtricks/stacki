// A paste's images saved into the project, the part Desktop and Studio share: each image's bytes (carried, or fetched
// through safeFetch by remoteImage.ts) are checked to be a real raster image and saved under a safe name that takes no
// other file's place. The host says where assets go and writes the file its own way.
import { assert } from '../../../shared/core/assert';
import {
  PASTE_IMPORT_LIMITS,
  pasteImageNames,
  pasteImageStem,
  type PasteImageUse,
  type PasteImportImage,
  type PasteImportResult,
} from '../../../shared/properties/pasteImport';
import { folderHolding } from '../../../shared/properties/projectFolders';
import { SAFE_FETCH_LIMITS, type SafeFetch } from '../safeFetch/safeFetch';
import { fetchRemoteImage } from './remoteImage';
import { rasterKind } from './rasterImage';

export const PASTE_STORE_LIMITS = {
  /** How long one paste's images may take altogether; each fetch also stops at safeFetch's own deadline. */
  batchTimeoutMs: 45_000,
  /** Fetches of one paste at once: within safeFetch's per-host slots, so one paste never waits behind itself. */
  fetchesAtOnceMax: 4,
} as const satisfies Record<string, number>;

// What the site serves as it is must be under public/; what Astro optimizes, under src/, `src/assets` as Astro lays it.
function folderFor(use: PasteImageUse, assetFolders: readonly string[]): string | undefined {
  const preferred = use === 'optimized' ? 'src/assets' : 'public';
  if (folderHolding(assetFolders, `${preferred}/image.png`) !== undefined) {
    return preferred;
  }
  const root = use === 'optimized' ? 'src' : 'public';
  return assetFolders.find((folder) => folder === root || folder.startsWith(`${root}/`));
}

// A hosted image fetched within what the paste has left: its bytes (a fetched image is held to safeFetch's body bound,
// below a carried one's) and its time. Nothing is fetched once either has run out.
async function fetchWithin(url: string, fetch: SafeFetch, remainingBytes: number, batchEndMs: number): Promise<Buffer | undefined> {
  const bytesMax = Math.min(PASTE_IMPORT_LIMITS.imageBytesMax, SAFE_FETCH_LIMITS.bodyBytesMax, remainingBytes);
  const timeoutMs = Math.min(SAFE_FETCH_LIMITS.totalTimeoutMs, batchEndMs - Date.now());
  if (bytesMax > 0) {
    if (timeoutMs >= SAFE_FETCH_LIMITS.totalTimeoutMsMin) {
      return fetchRemoteImage(url, { fetch, bytesMax, timeoutMs });
    }
    return undefined;
  }
  return undefined;
}

/** Where pasted images go among the project's asset folders, or undefined when none will do. */
export function pasteImageFolder(use: PasteImageUse, assetFolders: readonly string[]): string | undefined {
  // A project with no folder under src/ among its assets still takes an image where the site serves it.
  return folderFor(use, assetFolders) ?? (use === 'optimized' ? folderFor('served', assetFolders) : undefined);
}

export interface PasteImageStore {
  /**
   * Saves `bytes` in the folder for `use` under the first of `names` that is free, never over another file, and answers
   * with its project path. Throws when it cannot be saved.
   */
  readonly save: (names: Iterable<string>, bytes: Buffer) => Promise<string>;
}

export async function importPasteImages(
  images: readonly PasteImportImage[],
  host: { readonly store: PasteImageStore; readonly fetch: SafeFetch; readonly report: (problem: string) => void },
): Promise<readonly PasteImportResult[]> {
  assert(images.length <= PASTE_IMPORT_LIMITS.imagesMax, 'A paste holds a bounded number of images');
  assert(PASTE_STORE_LIMITS.fetchesAtOnceMax <= SAFE_FETCH_LIMITS.inFlightPerHostMax, 'A paste fetches within safeFetch’s slots');
  const batchEndMs = Date.now() + PASTE_STORE_LIMITS.batchTimeoutMs;
  let remaining: number = PASTE_IMPORT_LIMITS.totalBytesMax;
  const fetched: (Buffer | undefined)[] = [];
  let next = 0;
  // Downloads run a few at a time; each takes its bytes off what the whole paste may hold.
  const worker = async () => {
    for (let index = next++; index < images.length; index = next++) {
      const source = images[index]?.source;
      assert(source !== undefined, 'An image has its source');
      const bytes = source.kind === 'bytes' ? Buffer.from(source.base64, 'base64') : await fetchWithin(source.url, host.fetch, remaining, batchEndMs);
      if (bytes !== undefined && bytes.length <= Math.min(PASTE_IMPORT_LIMITS.imageBytesMax, remaining)) {
        remaining -= bytes.length;
        fetched[index] = bytes;
      }
    }
  };
  await Promise.all(Array.from({ length: PASTE_STORE_LIMITS.fetchesAtOnceMax }, worker));
  // Saved one at a time and in the paste's order, so names are given in it. The same picture twice is one file.
  const results: PasteImportResult[] = [];
  const saved: { readonly bytes: Buffer; readonly path: string }[] = [];
  for (const [index, image] of images.entries()) {
    const bytes = fetched[index];
    const kind = bytes === undefined ? undefined : rasterKind(bytes);
    let path: string | undefined;
    if (bytes !== undefined && kind !== undefined) {
      path = saved.find((file) => file.bytes.equals(bytes))?.path;
      if (path === undefined) {
        try {
          path = await host.store.save(pasteImageNames(pasteImageStem(image.name), kind), bytes);
          saved.push({ bytes, path });
        } catch (error: unknown) {
          host.report(String(error));
        }
      }
    }
    results.push({ token: image.token, path });
  }
  assert(results.length === images.length, 'Every image has an answer');
  return results;
}
