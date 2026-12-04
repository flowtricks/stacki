// The first entry of each collection an inserted instance's required entry props need
// (requiredChoices.ts), read before the insert so the insert itself stays one edit. The order is the
// entry dropdown's (entryChoices.ts): the first row a designer would see is the one chosen for them.
// A collection that cannot be read leaves its prop unset, as before, never a guess.

import { assert } from '../../../shared/core/assert';
import { parseIpcPayload } from '../../../shared/ipc/ipcPayloads';
import { entryChoicesOf } from '../../features/props/entryChoices';
import { cmsTransport } from '../../ipc/editorEnvironment';
import type { FirstEntries } from '../model/requiredChoices';

export async function readFirstEntries(projectPath: string, collections: readonly string[]): Promise<FirstEntries> {
  assert(new Set(collections).size === collections.length, 'readFirstEntries: each collection is asked once');
  const answers = await Promise.all(
    collections.map(async (collection): Promise<readonly [string, string | undefined]> => {
      try {
        const payload = parseIpcPayload('content:entries', { projectPath, name: collection });
        const choices = entryChoicesOf(await cmsTransport.contentEntries(payload));
        return [collection, choices.kind === 'ready' ? choices.entries[0]?.id : undefined];
      } catch {
        return [collection, undefined];
      }
    }),
  );
  const out = new Map(answers);
  assert(out.size === collections.length, 'readFirstEntries: one answer per collection');
  return out;
}
