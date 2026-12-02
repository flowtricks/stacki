// Whether the server status dot is always shown ("Show server status" in Settings, off by default). The preference
// lives in the app's own settings file (main process, `showServerStatus`), once per person and never in a project.
//
// The renderer keeps one copy, read the first time the dot asks and replaced when the person flips the switch, so
// the dot follows the switch at once. Off until read: the dot is quiet by default, and a hidden dot that appears a
// moment later is better than a shown one that vanishes. Studio and the demo have no settings file and keep it off.
import { useSyncExternalStore } from 'react';
import { parseIpcPayload } from '../../../../shared/ipc/ipcPayloads';
import { parsePreferences } from '../../../../shared/ipc/preferences';

let alwaysShown = false;
let loadStarted = false;
const listeners = new Set<() => void>();

/** Used by the loader and by Settings when the switch flips. */
export function publishServerStatusShown({ shown }: { readonly shown: boolean }): void {
  if (shown === alwaysShown) {
    return;
  }
  alwaysShown = shown;
  for (const listener of [...listeners]) {
    listener();
  }
}

function currentServerStatusShown(): boolean {
  return alwaysShown;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  loadOnce();
  return () => {
    listeners.delete(listener);
  };
}

export function useServerStatusAlwaysShown(): boolean {
  return useSyncExternalStore(subscribe, currentServerStatusShown, currentServerStatusShown);
}

function loadOnce(): void {
  if (loadStarted) {
    return;
  }
  loadStarted = true;
  if (typeof window === 'undefined' || typeof window.avb?.settings !== 'function') {
    return;
  }
  // A reply that does not parse is reported like a failed read: the dot keeps its quiet default either way.
  void window.avb
    .settings(parseIpcPayload('settings:get', undefined))
    .then((reply: unknown) => publishServerStatusShown({ shown: parsePreferences(reply).showServerStatus }))
    .catch((error: unknown) => console.error('Reading the server status preference failed', error));
}
