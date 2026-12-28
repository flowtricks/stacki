// The project's style files as everything on screen lists them: one live list per project, shared by the Style panel's
// "Add custom styles in" and Settings > New style locations, so a stylesheet made, renamed or removed (by Stacki, an
// agent, another editor or a git checkout) reaches all of them at once, an open dropdown included.
//
// The list is read when its first reader mounts and again whenever the host says that files came or went. What is
// shown stays until the new list is in. Reads run one at a time with at most one waiting (coalescedRun.ts), so a burst
// of changes costs two. With no reader left the list is dropped, because nothing would keep it right.
import { useCallback, useEffect, useRef, useSyncExternalStore } from 'react';
import { assert } from '../../../shared/core/assert';
import type { Result } from '../../../shared/core/result';
import { onComponentStylesChanged, onStylesheetsChanged } from '../../ipc/editorEnvironment';
import { createCoalescedRun } from '../../lib/coalescedRun';
import { cleanError } from '../../lib/cleanError';
import type { HostState } from './model/host';
import { readAstroStyleFiles, readStyleFiles } from './stylePanelBridge';

type StyleFiles = HostState['files'];

export interface StyleFileList {
  readonly files: StyleFiles;
  /** Why the last read failed, or empty. The files are then those of the last read that worked. */
  readonly error: string;
  /** False until a first read worked: `files` is then empty because it is unknown, not because the project has none. */
  readonly listed: boolean;
}

interface StyleFileSource {
  readonly read: (project: string) => Promise<Result<StyleFiles, string>>;
  readonly onChanged: (callback: () => void) => () => void;
  /** The live lists by project path: one for each project on screen, removed with its last reader. */
  readonly lists: Map<string, LiveList>;
}

interface LiveList {
  readonly current: () => StyleFileList;
  readonly refresh: () => void;
  readonly listeners: Set<() => void>;
  readonly stop: () => void;
}

const NOT_LISTED: StyleFileList = { files: [], error: '', listed: false };
// An interrupted read (a host still starting) is tried again after a moment, this many times in all.
const READ_ATTEMPTS_MAX = 3;
const RETRY_DELAY_MS = 500;

/** The stylesheets of the project's style folders, an empty or never imported one included. */
export const STYLESHEETS: StyleFileSource = { read: readStyleFiles, onChanged: onStylesheetsChanged, lists: new Map() };
/** The `.astro` files that hold a `<style is:global>`. */
export const COMPONENT_STYLES: StyleFileSource = { read: readAstroStyleFiles, onChanged: onComponentStylesChanged, lists: new Map() };

/** The live list of `source` in `project`. A new `refreshKey` reads it again, for a change the host does not announce. */
export function useStyleFiles(source: StyleFileSource, project: string | undefined, refreshKey?: string): StyleFileList {
  const subscribe = useCallback((listener: () => void) => (project === undefined ? () => {} : join(source, project, listener)), [source, project]);
  const list = useSyncExternalStore(subscribe, () => (project === undefined ? undefined : source.lists.get(project)?.current()) ?? NOT_LISTED);
  const readFor = useRef(refreshKey);
  useEffect(() => {
    if (readFor.current !== refreshKey) {
      readFor.current = refreshKey;
      if (project !== undefined) {
        source.lists.get(project)?.refresh();
      }
    }
  }, [source, project, refreshKey]);
  return list;
}

function join(source: StyleFileSource, project: string, listener: () => void): () => void {
  const list = source.lists.get(project) ?? startList(source, project);
  list.listeners.add(listener);
  return () => {
    list.listeners.delete(listener);
    if (list.listeners.size === 0) {
      list.stop();
      source.lists.delete(project);
    }
  };
}

function startList(source: StyleFileSource, project: string): LiveList {
  assert(!source.lists.has(project), 'startList: a project has one list');
  const listeners = new Set<() => void>();
  let current = NOT_LISTED;
  let stopped = false;
  let failures = 0;
  let retry: ReturnType<typeof setTimeout> | undefined;
  const publish = (next: StyleFileList): void => {
    if (next.listed === current.listed && next.error === current.error && sameFiles(next.files, current.files)) {
      return;
    }
    current = sameFiles(next.files, current.files) ? { ...next, files: current.files } : next;
    for (const listener of listeners) {
      listener();
    }
  };
  const run = createCoalescedRun(async () => {
    const result = await source.read(project).catch((error: unknown) => ({ ok: false as const, error: cleanError(error) }));
    if (stopped) {
      return;
    }
    if (result.ok) {
      failures = 0;
      publish({ files: result.value, error: '', listed: true });
      return;
    }
    // A failed read is not an empty project: the last list that was read stays.
    publish({ ...current, error: result.error });
    failures += 1;
    if (failures < READ_ATTEMPTS_MAX) {
      retry = setTimeout(() => void run.request(), RETRY_DELAY_MS * failures);
    }
  });
  const refresh = (): void => {
    clearTimeout(retry);
    failures = 0;
    void run.request();
  };
  const stopListening = source.onChanged(refresh);
  window.addEventListener('online', refresh);
  window.addEventListener('focus', refresh);
  const list: LiveList = {
    current: () => current,
    refresh,
    listeners,
    stop: () => {
      stopped = true;
      clearTimeout(retry);
      stopListening();
      window.removeEventListener('online', refresh);
      window.removeEventListener('focus', refresh);
    },
  };
  source.lists.set(project, list);
  refresh();
  return list;
}

function sameFiles(left: StyleFiles, right: StyleFiles): boolean {
  return (
    left === right ||
    (left.length === right.length &&
      left.every((file, index) => {
        const other = right[index];
        return other !== undefined && file.path === other.path && file.rel === other.rel && file.size === other.size;
      }))
  );
}
