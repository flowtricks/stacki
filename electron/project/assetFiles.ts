// A project's asset files: the folders they live in, a path inside one,
// a name that is free, the tree the assets panel lists, and an image's pixel
// size read from its header.

import { installedAstro } from '../lib/installedAstro';
import type { AssetResults } from '../../shared/ipc/assetResults';
import { MAIN_LIMITS, directoryBudget } from '../lib/mainLimits';
import { isPathWithin } from '../lib/platform';
import { assert } from '../../shared/core/assert';
import { described, type Described } from '../../shared/properties/i18n/messageRef';
import type { AssetEntry } from '../lib/mainTypes';
import * as path from 'path';
import * as fs from 'fs';
import { createSliceClock } from '../lib/slicedWork';
import { directoryEntries } from '../lib/directoryEntries';
import { capture, toPosix } from '../lib/mainHelpers';
import { projectFoldersFor } from '../lib/projectFolders';
import { folderHolding, isAboveFolder } from '../../shared/properties/projectFolders';

// ---------------------------------------------------------------------------
// Assets (public/) — list, upload, move, rename, folders
// ---------------------------------------------------------------------------

export const publicDirectoryOf = (projectPath: string) => path.join(projectPath, 'public');

// Assets live in two places and they mean different things:
//
//   public/  copied to the site as-is; referenced by URL ("/hero.png")
//   src/     imported by the build; referenced by ESM import, and optimised
//            (this is where <Image> wants its images)
//
// So an asset is addressed by a ROOTED rel — "public/img/hero.png" or
// "src/assets/hero.png" — and every handler below takes that. The root is the
// first segment, which keeps one string identifying a file across listing,
// moving, renaming and picking, and makes a cross-root move just a move.
export const ASSET_ROOTS = ['public', 'src'];

// Media only under src/: everything else there is code. public/ lists whatever
// is in it — that folder exists to be served.
export const MEDIA_EXT = new RegExp(
  '\\.(png|jpe?g|gif|webp|avif|svg|ico|bmp|tiff?|' + 'mp4|webm|mov|m4v|ogv|mp3|wav|ogg|m4a|flac|aac|woff2?|ttf|otf|eot)$',
  'i',
);

export const rootOfRel = (rel: string) => String(rel || '').split('/')[0] ?? '';

// Refuses anything that escapes the two roots, and anything outside the
// project's asset folders (.stacki/folders.json; by default the whole of both
// roots), so configuring a folder can only narrow where the panel writes.
export function assetAbs(projectPath: string, rel: string) {
  const clean = String(rel || '').replace(/^\/+/, '');
  const root = rootOfRel(clean);
  if (!ASSET_ROOTS.includes(root)) {
    throw new Error('Invalid asset path');
  }
  const rootAbs = path.resolve(projectPath, root);
  const abs = path.resolve(projectPath, clean);
  if (!isPathWithin(rootAbs, abs)) {
    throw new Error('Invalid asset path');
  }
  // The resolved path, not the text: `src/assets/../pages` names src/pages.
  const resolved = toPosix(path.relative(path.resolve(projectPath), abs));
  if (folderHolding(projectFoldersFor(projectPath, 'assets'), resolved) === undefined) {
    throw new Error(`${resolved} is not in one of the project's asset folders.`);
  }
  return abs;
}

/**
 * Why a write may not touch the file at `rel`, or undefined when it may. Under
 * public/ every file is an asset: the folder exists to be served. Anywhere
 * else only media is: the rest is code (pages, components, stylesheets) that
 * only the document actors write, so a raw byte copy or a rename must never
 * reach it, whichever folders the project lists as asset folders
 * (test/electron/documents/singleWriter.test.ts).
 */
export function assetWriteRefusal(rel: string): Described | undefined {
  assert(rel.length > 0, 'assetWriteRefusal: the asset is named');
  if (rootOfRel(rel) === 'public') {
    return undefined;
  }
  assert(rootOfRel(rel) === 'src', 'assetWriteRefusal: an asset is under public/ or src/');
  if (MEDIA_EXT.test(rel)) {
    return undefined;
  }
  return described('assets.error.sourceCode', { name: path.posix.basename(rel) });
}

/**
 * Everything the assets panel lists: each root (`public`, `src`) that holds a
 * configured asset folder, the folders between a root and a configured folder
 * (so the tree reaches it), and each configured folder's tree. Under src/ only
 * media is listed. With the default folders this is both roots' whole trees,
 * as it always was.
 */
export interface AssetListing {
  readonly entries: AssetEntry[];
  readonly hasPublic: boolean;
}

/** The listing the renderer gets, with the version of the Astro that will import the files. */
export async function listProjectAssets(projectPath: string): Promise<AssetResults['assets:list']> {
  const { entries, hasPublic } = await listAssetEntries(projectPath);
  const astroVersion = astroVersionFor(projectPath);
  return { entries, missing: !hasPublic, ...(astroVersion === undefined ? {} : { astroVersion }) };
}

// The project's own Astro, or the one a workspace installed above it, as Node finds it: nearest folder first. Each step
// is one folder up, so the walk ends at the disk's root.
function astroVersionFor(projectPath: string): string | undefined {
  let folder = path.resolve(projectPath);
  let version = installedAstro(folder);
  while (version === undefined && path.dirname(folder) !== folder) {
    folder = path.dirname(folder);
    version = installedAstro(folder);
  }
  return version;
}

export async function listAssetEntries(projectPath: string): Promise<AssetListing> {
  const folders = projectFoldersFor(projectPath, 'assets');
  const entries: AssetEntry[] = [];
  let hasPublic = false;
  for (const root of ASSET_ROOTS) {
    const rootFolders = folders.filter((folder) => rootOfRel(folder) === root);
    const rootDirectory = path.join(projectPath, root);
    if (rootFolders.length === 0 || !fs.existsSync(rootDirectory)) {
      continue;
    }
    if (root === 'public') {
      hasPublic = true;
    }
    // The roots themselves are entries, so the panel navigates and drops into
    // them with the folder handling it already has.
    entries.push({ rel: root, name: root, parent: '', isDir: true, root, isRoot: true });
    const listed = new Set<string>([root]);
    for (const folder of rootFolders) {
      const directory = path.join(projectPath, ...folder.split('/'));
      if (!fs.existsSync(directory)) {
        continue;
      }
      // Folders between the root and the configured one, then the folder itself.
      const segments = folder.split('/');
      for (let depth = 2; depth <= segments.length; depth++) {
        const rel = segments.slice(0, depth).join('/');
        assert(depth === 2 || isAboveFolder(folders, segments.slice(0, depth - 1).join('/')), 'listAssetEntries: each step leads to the folder');
        if (!listed.has(rel)) {
          listed.add(rel);
          entries.push({ rel, name: segments[depth - 1] ?? rel, parent: segments.slice(0, depth - 1).join('/'), isDir: true, root });
        }
      }
      for (const entry of await listAssetTree(directory, folder, { mediaOnly: root === 'src' })) {
        if (!listed.has(entry.rel)) {
          listed.add(entry.rel);
          entries.push(entry);
        }
      }
    }
  }
  assert(entries.length === new Set(entries.map((entry) => entry.rel)).size, 'listAssetEntries: each path is listed once');
  return { entries, hasPublic };
}

// A destination name that doesn't collide: name.ext, name-1.ext, name-2.ext and on.
export function uniqueTarget(directory: string, name: string) {
  const ext = path.extname(name);
  const base = path.basename(name, ext);
  let candidate = name;
  let i = 1;
  // Each retry meets a name already taken, so the directory's own entry count bounds how many
  // there can be: one more than that always finds a free name. Read once, on the first collision.
  let attemptsMax = 0;
  while (fs.existsSync(path.join(directory, candidate))) {
    if (attemptsMax === 0) {
      attemptsMax = fs.readdirSync(directory).length + 1;
    }
    assert(i <= attemptsMax, 'uniqueTarget: a directory cannot hold more taken names than it has entries');
    candidate = `${base}-${i++}${ext}`;
  }
  return path.join(directory, candidate);
}

// An image's pixel size, read from the file's own header.
//
// Astro takes the intrinsic size straight from a local asset — only a remote
// source gets `inferSize`. So a width/height field over a project file should
// say what that size IS, and to do that the app has to know it without waiting
// for a thumbnail somewhere to finish decoding.
export function imageSizeOf(abs: string) {
  let fd;
  try {
    fd = fs.openSync(abs, 'r');
    const head = Buffer.alloc(32768);
    const read = fs.readSync(fd, head, 0, head.length, 0);
    const buf = head.subarray(0, read);

    // PNG: IHDR is always the first chunk.
    if (buf.length > 24 && buf.toString('binary', 1, 4) === 'PNG') {
      return { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) };
    }
    // GIF: little-endian in the logical screen descriptor.
    if (buf.length > 10 && buf.toString('binary', 0, 3) === 'GIF') {
      return { w: buf.readUInt16LE(6), h: buf.readUInt16LE(8) };
    }
    const webp = webpImageSize(buf);
    if (webp) {
      return webp;
    }
    // JPEG: walk the segments to the start-of-frame, which carries the size.
    if (buf.length > 4 && buf[0] === 0xff && buf[1] === 0xd8) {
      let at = 2;
      while (at + 9 < buf.length) {
        if (buf[at] !== 0xff) {
          at += 1;
          continue;
        }
        const marker = buf.readUInt8(at + 1);
        const segmentLength = buf.readUInt16BE(at + 2);
        // SOF0…SOF15, minus the four that aren't frame headers.
        if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc, 0xd8].includes(marker)) {
          return { h: buf.readUInt16BE(at + 5), w: buf.readUInt16BE(at + 7) };
        }
        at += 2 + segmentLength;
      }
    }
    // SVG: width/height when they're absolute, else the viewBox's own units.
    if (/\.svg$/i.test(abs)) {
      const text = buf.toString('utf8');
      const tag = text.match(/<svg\b[^>]*>/i)?.[0] || '';
      const dimension = (name: string) => {
        const raw = tag.match(new RegExp(`\\b${name}\\s*=\\s*["']([^"']+)["']`, 'i'))?.[1];
        return raw && /^[\d.]+(px)?$/i.test(raw.trim()) ? Math.round(parseFloat(raw)) : undefined;
      };
      const width = dimension('width');
      const height = dimension('height');
      if (width && height) {
        return { w: width, h: height };
      }
      const box = tag.match(/\bviewBox\s*=\s*["']\s*[-\d.]+\s+[-\d.]+\s+([\d.]+)\s+([\d.]+)/i);
      if (box) {
        return {
          w: Math.round(parseFloat(capture(box, 1))),
          h: Math.round(parseFloat(capture(box, 2))),
        };
      }
    }
  } catch {
    /* unreadable or a format we don't decode — the caller falls back */
  } finally {
    if (fd !== undefined) {
      try {
        fs.closeSync(fd);
      } catch {
        /* already gone */
      }
    }
  }
  return undefined;
}

export const ASSET_LIST_LIMITS = {
  // Stats in flight at once on libuv's thread pool: a batching choice, not a cap. Every file is still stat'ed.
  statBatchCount: 64,
} as const satisfies Record<string, number>;

/**
 * The asset entries of the folder `root` (whose rooted rel is `rel`) and everything below it, in name order, folders
 * before what they hold. Every filesystem call is asynchronous and the JavaScript work between them is sliced
 * (slicedWork.ts), so a folder of any size never blocks the main process: a synchronous directory read or stat waits
 * on the main thread for as long as the system takes, and on Windows that was seconds for a 50,000-file folder
 * (directoryEntries.ts).
 */
export async function listAssetTree(root: string, rel: string, options: { readonly mediaOnly: boolean }): Promise<AssetEntry[]> {
  const entries: AssetEntry[] = [];
  // Folders are only worth showing when something is in them, which for src/
  // means "holds media somewhere below" — otherwise every component folder in
  // the project would show up as an empty asset folder.
  const checkDirectory = directoryBudget(root);
  const mediaOnly = options.mediaOnly;
  // Under src/ only media is an asset; under public/ every file is.
  const listsFile = (name: string): boolean => (mediaOnly ? MEDIA_EXT.test(name) : true);
  const clock = createSliceClock();
  // Recursion depth is the folder depth, which directoryBudget bounds (asserted below).
  async function walk(directory: string, rel: string, depth: number): Promise<boolean> {
    let held = false;
    let names: fs.Dirent[] = [];
    try {
      names = await directoryEntries(directory);
    } catch {
      return false;
    }
    checkDirectory(directory, names.length);
    assert(depth <= MAIN_LIMITS.directoryDepthMax, 'listAssetTree: the budget bounds depth');
    const listedNames = names.filter((entry) => !entry.name.startsWith('.') && entry.name !== 'node_modules');
    // The one stat a file costs gives its size and its modified time (the panel's Newest and Oldest sorts).
    const files = listedNames.filter((entry) => (entry.isDirectory() ? false : listsFile(entry.name)));
    const infos = await statsOf(directory, files);
    assert(infos.length === files.length, 'listAssetTree: one stat answer per file');
    let fileIndex = 0;
    for (const entry of listedNames) {
      const full = path.join(directory, entry.name);
      const entryRel = `${rel}/${entry.name}`;
      if (entry.isDirectory()) {
        const at = entries.length;
        const placeholder: AssetEntry = {
          rel: entryRel,
          name: entry.name,
          parent: rel,
          isDir: true,
          root: rootOfRel(rel),
        };
        entries.push(placeholder);
        const any = await walk(full, entryRel, depth + 1);
        if (any) {
          held = true;
        } else if (mediaOnly) {
          entries.splice(at, 1);
        } // nothing below it — not an asset folder
      } else {
        if (!listsFile(entry.name)) {
          continue;
        }
        // A file gone between the read and the stat lists as empty, with no time.
        const info = infos[fileIndex];
        fileIndex += 1;
        held = true;
        const file = { rel: entryRel, name: entry.name, parent: rel, isDir: false as const, size: info?.size ?? 0, abs: full, root: rootOfRel(rel) };
        entries.push(info === undefined ? file : { ...file, modifiedMs: Math.max(0, Math.floor(info.mtimeMs)) });
        // A folder of tens of thousands of files is that many pushes: the main thread returns to its events between slices.
        await clock.yieldIfDue();
      }
    }
    assert(fileIndex === files.length, 'listAssetTree: every stat answer is used');
    return held;
  }

  await walk(root, rel, 0);
  return entries;
}

/**
 * Each file's stat, or undefined for one gone meanwhile, in order: a batch at a time on the thread pool. A batch's
 * paths are joined when it is sent, not all up front: joining 50,000 paths in one go is a block of its own on the main
 * thread (about 20 ms on a fast Mac, several times that on a slow one), where a batch's 64 cost nothing.
 */
async function statsOf(directory: string, files: readonly fs.Dirent[]): Promise<(fs.Stats | undefined)[]> {
  const infos: (fs.Stats | undefined)[] = [];
  // Bounded by the files given: each batch takes the next statBatchCount of them.
  for (let start = 0; start < files.length; start += ASSET_LIST_LIMITS.statBatchCount) {
    const batch = files.slice(start, start + ASSET_LIST_LIMITS.statBatchCount);
    const answers = await Promise.all(batch.map((entry) => fs.promises.stat(path.join(directory, entry.name)).catch(() => undefined)));
    infos.push(...answers);
  }
  return infos;
}

export function webpImageSize(buf: Buffer) {
  // WebP: VP8 (lossy), VP8L (lossless) and VP8X (extended) each differ.
  if (buf.length > 30 && buf.toString('binary', 0, 4) === 'RIFF' && buf.toString('binary', 8, 12) === 'WEBP') {
    const kind = buf.toString('binary', 12, 16);
    if (kind === 'VP8 ') {
      return { w: buf.readUInt16LE(26) & 0x3fff, h: buf.readUInt16LE(28) & 0x3fff };
    }
    if (kind === 'VP8L') {
      const bits = buf.readUInt32LE(21);
      return { w: (bits & 0x3fff) + 1, h: ((bits >> 14) & 0x3fff) + 1 };
    }
    if (kind === 'VP8X') {
      const width = 1 + buf.readUIntLE(24, 3);
      const height = 1 + buf.readUIntLE(27, 3);
      return { w: width, h: height };
    }
  }
  return undefined;
}
