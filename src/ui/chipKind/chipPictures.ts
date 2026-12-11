// The picture a purple chip shows in place of its image icon when its value is an image import
// (`inline1` bound to `import inline1 from '../assets/inline-1.webp'`).
//
// Chips are DOM the editors own, so the picture is not a child: the controller writes two things on the chip, the
// attribute `data-chip-picture` and the custom property `--chip-picture`, and the icon stylesheet (chipIcons.tsx)
// paints the `::before` box with it instead of the mask. Until the picture has loaded the chip keeps its icon, and a
// chip whose file is missing, too large, not an image or broken keeps it for good: nothing is shown as an error.
//
// It shares the rules and the loader of the picker's rows (importedImagePicture.ts, assetThumbnails.ts): the file comes
// from the project's own listing through the main process's path resolver, large files are skipped, and the
// thumbnail queue reads a couple of files at a time however many chips ask.

import type { WireAssetEntry } from '../../../shared/ipc/ipcResults';
import { resolveAssetImport } from '../../ipc/assetBridge';
import { sourceCandidates } from '../AssetThumb';
import { THUMBNAIL_EXT, thumbnailAddress } from '../assetThumbnails';
import { importPictureKey, pictureEntryOf } from '../importedImagePicture';
import type { ChipValueListener } from './chipKindDecorator';
import { CHIP_PICTURE_ATTRIBUTE, CHIP_PICTURE_PROPERTY } from './chipPictureNames';

/** Resolved imports remembered per file; a file with more is generated, and the rest are asked again. */
const RESOLVED_MAX = 256;
/** The tracked chips at which detached ones are first swept out. */
const PRUNE_AT_FIRST = 64;

/** What the controller reads when it needs a picture: the project, the open file and the project's files so far. */
export interface ChipPictureSite {
  readonly projectPath: string | undefined;
  readonly filePath: string | undefined;
  readonly entries: readonly WireAssetEntry[] | undefined;
}

export interface ChipPictures {
  /** Reads a decorated chip: starts its picture when its value is an image import. */
  readonly observe: ChipValueListener;
  /** The site changed (files arrived, another file opened): chips still waiting ask again. */
  readonly refresh: () => void;
  /** Whether any chip has asked for a picture, so the host knows the project's files are worth reading. */
  readonly wanted: () => boolean;
  readonly dispose: () => void;
}

interface Tracked {
  readonly spec: string;
}

function styleOf(chip: Element): CSSStyleDeclaration | undefined {
  const view = chip.ownerDocument.defaultView;
  if (view !== null && chip instanceof view.HTMLElement) {
    return chip.style;
  }
  return undefined;
}

function clearPicture(chip: Element): void {
  if (chip.hasAttribute(CHIP_PICTURE_ATTRIBUTE)) {
    chip.removeAttribute(CHIP_PICTURE_ATTRIBUTE);
    styleOf(chip)?.removeProperty(CHIP_PICTURE_PROPERTY);
  }
}

/** One controller per window region; `site` is read fresh each time, so it never holds a stale project. */
export function createChipPictures(site: () => ChipPictureSite, onWanted: () => void): ChipPictures {
  const tracked = new Map<Element, Tracked>();
  const resolved = new Map<string, Promise<string | undefined>>();
  let disposed = false;
  let asked = false;
  let pruneAt = PRUNE_AT_FIRST;

  const resolveRel = (projectPath: string, filePath: string, spec: string): Promise<string | undefined> => {
    const key = `${filePath}\u0000${spec}`;
    const known = resolved.get(key);
    if (known !== undefined) {
      return known;
    }
    if (resolved.size >= RESOLVED_MAX) {
      resolved.clear();
    }
    const answer = resolveAssetImport(projectPath, filePath, spec).then((result) => (result.ok ? result.rel : undefined));
    resolved.set(key, answer);
    return answer;
  };

  const start = (chip: Element, spec: string): void => {
    const now = site();
    tracked.set(chip, { spec });
    if (now.projectPath === undefined || now.filePath === undefined || now.entries === undefined) {
      return;
    }
    const { projectPath, filePath, entries } = now;
    void resolveRel(projectPath, filePath, spec).then(async (rel) => {
      const entry = pictureEntryOf(entries, rel);
      if (entry === undefined || disposed || tracked.get(chip)?.spec !== spec) {
        return;
      }
      const source = sourceCandidates(entry.abs)[0];
      if (source === undefined) {
        return;
      }
      const address = await thumbnailAddress(importPictureKey(entry), source, { wanted: THUMBNAIL_EXT.test(entry.name) });
      if (disposed || tracked.get(chip)?.spec !== spec) {
        return;
      }
      // The chip changes only once the picture has loaded, so a broken file never replaces the icon with a blank.
      const view = chip.ownerDocument.defaultView;
      if (view === null) {
        return;
      }
      const image = new view.Image();
      image.onload = () => {
        if (!disposed && tracked.get(chip)?.spec === spec && chip.isConnected) {
          chip.setAttribute(CHIP_PICTURE_ATTRIBUTE, '');
          styleOf(chip)?.setProperty(CHIP_PICTURE_PROPERTY, `url("${address}")`);
        }
      };
      image.src = address;
    });
  };

  const prune = (): void => {
    for (const chip of tracked.keys()) {
      if (!chip.isConnected) {
        tracked.delete(chip);
      }
    }
  };

  return {
    observe: (chip, value) => {
      const spec = value.kind === 'image' ? value.source : undefined;
      if (spec === undefined || spec === '') {
        if (tracked.delete(chip)) {
          clearPicture(chip);
        }
        return;
      }
      const known = tracked.get(chip);
      if (known?.spec === spec) {
        return;
      }
      // Chips that left the page are forgotten as the map grows, so it holds about as many as are drawn.
      if (known === undefined && tracked.size >= pruneAt) {
        prune();
        pruneAt = Math.max(PRUNE_AT_FIRST, tracked.size * 2);
      }
      clearPicture(chip);
      if (!asked) {
        asked = true;
        onWanted();
      }
      start(chip, spec);
    },
    refresh: () => {
      for (const [chip, { spec }] of [...tracked]) {
        if (chip.isConnected) {
          if (!chip.hasAttribute(CHIP_PICTURE_ATTRIBUTE)) {
            start(chip, spec);
          }
        } else {
          tracked.delete(chip);
        }
      }
    },
    wanted: () => asked,
    dispose: () => {
      disposed = true;
      for (const chip of tracked.keys()) {
        clearPicture(chip);
      }
      tracked.clear();
    },
  };
}
