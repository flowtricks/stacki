// What each assets:* channel answers: listing, uploading, converting and moving the project's images and files.
// Its own file because Studio shares the code that uses these channels: ipcResults.ts, the inventory of every
// channel, imports the types of Desktop-only features, and each one Studio vendored to read these counted against
// the number of files a Studio release may hold (studio/scripts/releaseBundle.ts).

import type { PasteImportResult } from '../properties/pasteImport';
import type { MediaResult } from '../properties/mediaHosting';
import type { ConversionResult } from './assetConversion';
import type { WireAssetEntry } from './ipcWire';

export interface AssetResults {
  readonly 'assets:delete':
    | {
        readonly ok: false;
      }
    | {
        readonly ok: true;
      };
  readonly 'assets:dimensions': {
    readonly dims:
      | undefined
      | {
          readonly w: number;
          readonly h: number;
        };
  };
  readonly 'assets:list': {
    readonly entries: ReadonlyArray<WireAssetEntry>;
    readonly missing: boolean;
    /** The installed Astro's version, which decides what an imported asset is; absent when no Astro can be read. */
    readonly astroVersion?: string;
  };
  readonly 'assets:mkdir': {
    readonly ok: true;
  };
  readonly 'assets:move':
    | {
        readonly ok: false;
      }
    | {
        readonly ok: true;
        /** Where the file or folder landed; its name differs from the source's when that name was taken. */
        readonly rel: string;
      };
  readonly 'assets:pickUpload': {
    readonly added: number;
  };
  readonly 'assets:readText': {
    readonly text: string;
  };
  readonly 'assets:convert': ConversionResult;
  readonly 'assets:rename': {
    readonly ok: true;
  };
  readonly 'assets:importPasted': {
    readonly results: ReadonlyArray<PasteImportResult>;
  };
  readonly 'assets:upload': {
    readonly added: number;
  };
  readonly 'assets:writeText': {
    readonly ok: true;
  };
  /** Whether a file was chosen and written over the asset; a refusal says why. */
  readonly 'assets:replace': MediaResult<boolean>;
}
