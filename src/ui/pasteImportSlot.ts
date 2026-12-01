// Where a rich text editor's pasted images go. The editors sit deep inside panels that are not told which project is
// open; the app says it here, and only while this person may add assets. With no project said, a paste brings in its
// words and reports the images it could not.
import { useEffect, useSyncExternalStore } from 'react';

let project: string | undefined;
const listeners = new Set<() => void>();

function set(next: string | undefined): void {
  if (next !== project) {
    project = next;
    listeners.forEach((listener) => listener());
  }
}

/** Called once by the app around the editors: the open project, or undefined where no asset may be added. */
export function usePasteImportHost(projectPath: string | undefined): void {
  useEffect(() => {
    set(projectPath);
    return () => set(undefined);
  }, [projectPath]);
}

export function pasteImportProject(): string | undefined {
  return project;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function usePasteImportProject(): string | undefined {
  return useSyncExternalStore(subscribe, pasteImportProject);
}
