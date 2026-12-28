// What each channel of the CMS and content handlers answers (electron/handlers/cmsHandlers.ts and
// contentHandlers.ts): JSON data files, content collections, and the import path an entry's image resolves to.
// Its own file because Studio shares the code that uses these channels: ipcResults.ts, the inventory of every
// channel, imports the types of Desktop-only features, and each one Studio vendored to read these counted against
// the number of files a Studio release may hold (studio/scripts/releaseBundle.ts).

import type { MessageRef } from '../core/i18n/messageReference';
import type { ConstantEditReply, ConstantListingReply } from '../properties/cmsConstants';
import type { RemoteResult } from '../properties/cmsRemote';
import type { AstroRemoteEditAnswer, AstroRemoteReadAnswer } from '../properties/astroContent';
import type { Data } from '../core/boundary';
import type {
  WireCmsFile,
  WireLoaderInfo,
  WireContentConfig,
  WireEntry,
  WireCollection,
  WireMove,
  WirePointer,
  WireImageEdit,
  WireValidationResult,
} from './ipcWire';

export interface ContentResults {
  readonly 'cms:assetRef':
    | {
        readonly value: string;
        readonly name?: never;
        readonly asset?: never;
      }
    | {
        readonly name: string;
        readonly asset: string;
        readonly value?: never;
      };
  readonly 'cms:constants': ConstantListingReply;
  readonly 'cms:create': {
    readonly rel: string;
  };
  readonly 'cms:delete': {
    readonly ok: true;
    readonly rewritten: ReadonlyArray<string>;
  };
  readonly 'cms:editConstants': ConstantEditReply;
  readonly 'cms:list': {
    readonly files: ReadonlyArray<WireCmsFile>;
  };
  readonly 'cms:meta': {
    readonly meta: {
      readonly [key: string]: unknown;
    };
  };
  readonly 'cms:read': {
    readonly data: unknown;
  };
  readonly 'cms:setMeta': {
    readonly ok: true;
  };
  readonly 'cms:usage': {
    readonly files: ReadonlyArray<string>;
  };
  readonly 'cms:write': {
    readonly ok: true;
  };
  readonly 'content:collections':
    | {
        readonly collections: ReadonlyArray<never>;
        readonly missing?: true;
        readonly error?: string;
        readonly configPath?: string;
        readonly covered?: never;
      }
    | {
        readonly collections: ReadonlyArray<{
          readonly name: string;
          readonly editable: undefined | boolean;
          readonly loader: undefined | (WireLoaderInfo & { readonly kind: string });
          readonly hasSchema: boolean;
          /** The collection's JSON Schema, as `content:config` sends it; parsed by the CMS panel's schema reader. */
          readonly schema: undefined | Data;
          readonly freeform: boolean;
          readonly error: undefined | string;
          readonly count: number;
        }>;
        readonly covered: {
          readonly files: ReadonlyArray<string>;
          readonly dirs: ReadonlyArray<string>;
        };
        readonly configPath: undefined | string;
      };
  readonly 'content:config': WireContentConfig;
  readonly 'content:entries': {
    readonly entries: ReadonlyArray<WireEntry>;
    readonly readOnly: boolean;
    readonly reason?: undefined | string;
    readonly reasonRef?: undefined | MessageRef;
    readonly idsAreGuesses?: boolean;
    readonly idNote?: undefined | string;
    readonly idNoteRef?: undefined | MessageRef;
    readonly shape?: string;
    readonly parsed?: boolean;
    readonly parserNote?: undefined | string;
    readonly parserNoteRef?: undefined | MessageRef;
    readonly collection: WireCollection;
  };
  readonly 'content:remoteEdit': RemoteResult<AstroRemoteEditAnswer>;
  readonly 'content:remoteRead': RemoteResult<AstroRemoteReadAnswer>;
  readonly 'content:rename': {
    readonly renamed: boolean;
    readonly pointers: number;
    readonly files: ReadonlyArray<string>;
  };
  readonly 'content:renamePlan': {
    readonly entry: {
      readonly id: string;
      readonly file: string;
    };
    readonly collection: string;
    readonly from: string;
    readonly to: string;
    readonly move: WireMove;
    readonly pointers: ReadonlyArray<WirePointer>;
    readonly imageEdits: ReadonlyArray<WireImageEdit>;
  };
  readonly 'content:sampleEntry': {
    readonly entry: Data;
    readonly error?: undefined | string;
  };
  readonly 'content:sampleValue': {
    readonly value: Data;
    readonly error?: undefined | string;
  };
  readonly 'content:targets': {
    readonly targets: ReadonlyArray<{
      readonly id: string;
      readonly title: string;
    }>;
  };
  readonly 'content:validate': WireValidationResult;
  readonly 'content:writeEntry': {
    readonly ok: true;
    readonly changed: boolean;
  };
  readonly 'project:resolveImport': {
    readonly path: undefined | string;
  };
}
