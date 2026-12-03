// What the editors know about the open project's formatting (`format:info`, docs/formatting.md): which formatter runs,
// the setting, and the code style. Read once per project and again when the setting changes, the window comes back
// (a config edited elsewhere), or a caller asks; one held answer per project, the newest read winning.
//
// The code style also sets every editor's tab width (codeTabWidth.ts, read by codeEditorIndent.ts), so code shows at
// the width the project's formatter writes it.
import { createContext, useContext, useEffect, useSyncExternalStore } from 'react';
import { assert } from '../../../shared/core/assert';
import type { FormatInfo } from '../../../shared/ipc/formatting';
import { CODE_FORMAT_HOSTED, readFormatInfo } from '../../ipc/codeFormatBridge';
import { setCodeTabWidth } from './codeTabWidth';

/** The project an editor formats for: given by the app shell around everything that shows a project's code. */
export const CodeFormatProject = createContext<string | undefined>(undefined);

export type ProjectFormatting =
  | { readonly kind: 'unhosted' }
  | { readonly kind: 'no-project' }
  | { readonly kind: 'reading' }
  | { readonly kind: 'failed' }
  | { readonly kind: 'ready'; readonly info: FormatInfo };

// One object per state, so the store's snapshot is the same value until something changes (useSyncExternalStore).
const UNHOSTED: ProjectFormatting = { kind: 'unhosted' };
const NO_PROJECT: ProjectFormatting = { kind: 'no-project' };
const READING: ProjectFormatting = { kind: 'reading' };
const HELD_PROJECTS_MAX = 4;
const held = new Map<string, ProjectFormatting>();
const reads = new Map<string, number>();
const listeners = new Set<() => void>();
let readSerial = 0;

export function projectFormattingOf(projectPath: string | undefined): ProjectFormatting {
  if (!CODE_FORMAT_HOSTED) {
    return UNHOSTED;
  }
  if (projectPath === undefined) {
    return NO_PROJECT;
  }
  return held.get(projectPath) ?? READING;
}

/** Reads the project's formatting again; the editors and Settings redraw from the answer. */
export async function refreshProjectFormatting(projectPath: string): Promise<void> {
  if (!CODE_FORMAT_HOSTED) {
    return;
  }
  readSerial += 1;
  const serial = readSerial;
  reads.set(projectPath, serial);
  let next: ProjectFormatting;
  try {
    const info = await readFormatInfo(projectPath);
    next = info === undefined ? { kind: 'failed' } : { kind: 'ready', info };
  } catch {
    next = { kind: 'failed' };
  }
  if (reads.get(projectPath) !== serial) {
    return;
  }
  held.delete(projectPath);
  held.set(projectPath, next);
  // The oldest projects go first: a person switches between a few, never hundreds.
  for (const key of held.keys()) {
    if (held.size <= HELD_PROJECTS_MAX) {
      break;
    }
    held.delete(key);
  }
  if (next.kind === 'ready') {
    setCodeTabWidth(next.info.style.tabWidth);
  }
  assert(held.size <= HELD_PROJECTS_MAX, 'refreshProjectFormatting: the held answers are bounded');
  assert(held.get(projectPath) === next, 'refreshProjectFormatting: the newest answer is the one held');
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The project's formatting, read on first use and again when the window returns. */
export function useProjectFormatting(projectPath: string | undefined): ProjectFormatting {
  const state = useSyncExternalStore(subscribe, () => projectFormattingOf(projectPath));
  useEffect(() => {
    if (projectPath === undefined || !CODE_FORMAT_HOSTED) {
      return undefined;
    }
    if (!held.has(projectPath)) {
      void refreshProjectFormatting(projectPath);
    }
    const again = (): void => void refreshProjectFormatting(projectPath);
    window.addEventListener('focus', again);
    return () => window.removeEventListener('focus', again);
  }, [projectPath]);
  return state;
}

/** The project the surrounding app shell formats for. */
export function useCodeFormatProject(): string | undefined {
  return useContext(CodeFormatProject);
}
