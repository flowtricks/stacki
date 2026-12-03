// Studio's formatting host, in place of Desktop's src/ipc/codeFormatBridge.ts (scripts/shared-source.json). Studio
// cannot run the project's node_modules, and an in-browser formatter does not fit its release budget (2.1 MB of
// Prettier against 74 KB of room, docs/formatting.md "Studio"), so every editor shows Format disabled with a tooltip
// saying formatting runs in the Stacki app.
import { err } from '../../../vendor/stacki/shared/core/result';
import type { FormatInfo, FormatTextReply } from '../../../vendor/stacki/shared/ipc/formatting';
import type { ExplorerPath } from '../../../vendor/stacki/shared/ipc/fileExplorer';

/** Whether this host can run a project's formatter at all. */
export const CODE_FORMAT_HOSTED = false;

export function formatProjectText(_projectPath: string, _path: ExplorerPath, _text: string): Promise<FormatTextReply> {
  return Promise.resolve(err({ code: 'unavailable' }));
}

export function readFormatInfo(_projectPath: string): Promise<FormatInfo | undefined> {
  return Promise.resolve(undefined);
}
