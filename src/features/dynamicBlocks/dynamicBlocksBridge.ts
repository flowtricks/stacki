// The renderer's side of `page:dynamicComponents` (shared/page/dynamicComponents.ts): which component each loop item's
// dynamic tag renders on the open file. The reply is parsed here, before anything reads it.
import type { Data } from '../../../shared/core/boundary';
import { parseIpcPayload } from '../../../shared/ipc/ipcPayloads';
import { parseDynamicComponentsReply, type DynamicComponentsReply } from '../../../shared/page/dynamicComponents';

/** What the hook needs from main; tests hand in their own. */
export interface DynamicBlocksBridge {
  /** Undefined when this window's bridge has no such method: the app was updated without a restart. */
  readonly read: (request: {
    readonly projectPath: string;
    readonly pagePath: string;
    readonly source: string;
    readonly astroProps?: Data | undefined;
  }) => Promise<DynamicComponentsReply> | undefined;
}

export const mainDynamicBlocksBridge: DynamicBlocksBridge = {
  read: (request) => {
    if (typeof Reflect.get(window.avb, 'dynamicComponents') !== 'function') {
      return undefined;
    }
    const payload = parseIpcPayload('page:dynamicComponents', request);
    return window.avb.dynamicComponents(payload).then(parseDynamicComponentsReply);
  },
};
