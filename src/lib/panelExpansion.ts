/*
 * Side panels that can fill the editor: a panel that opts in moves out of the left panel and covers the canvas
 * area (the region the CMS and the Variables sheet cover), so a wide job gets the editor's width, and comes back
 * to the left panel at the width it had. The AI chat does the same with its own window state (DesktopAi.tsx);
 * this is the same idea for any other panel, so one opts in by adding its name to EXPANDABLE_PANELS and mounting
 * a cover for it (src/app/shell/ExpandedPanelCover.tsx).
 *
 * Whether a panel is expanded is remembered per project, so a project reopens the way it was left. It is a
 * way of looking at the project, not part of the site, so it lives in this app's local storage (projectPreference.ts),
 * never in a tracked `.stacki/` file. The left panel and the cover read one in-memory copy through a subscription,
 * so both agree in the same frame; storage is read once per panel and project, and written on each change.
 */
import { useSyncExternalStore } from 'react';
import { assert } from '../../shared/core/assert';
import { forgetProjectPreference, loadProjectPreference, saveProjectPreference, type PreferenceStorage, type ProjectPreferenceSpec } from './projectPreference';

/** The panels that can fill the editor. Add a name here and a cover in the shell to opt a panel in. */
export const EXPANDABLE_PANELS = ['assets'] as const;
export type ExpandablePanel = (typeof EXPANDABLE_PANELS)[number];

/** The host's expand toggle, as a panel's "⋯" menu reads it: where the panel is now, and the way to the other place. */
export interface PanelExpansion {
  readonly expanded: boolean;
  readonly onToggle: () => void;
}

/** Projects whose expanded panel is remembered; the least recently changed is forgotten first. */
export const PANEL_EXPANSION_PROJECTS_MAX = 50;

/** Panels times remembered projects: the in-memory copy never holds more than storage could. */
const EXPANSION_MEMORY_MAX = EXPANDABLE_PANELS.length * PANEL_EXPANSION_PROJECTS_MAX;

function specFor(panel: ExpandablePanel): ProjectPreferenceSpec<boolean> {
  return {
    storageKey: `stacki.panelExpansion.${panel}`,
    projectsMax: PANEL_EXPANSION_PROJECTS_MAX,
    parseValue: (stored) => (stored === true ? true : undefined),
  };
}

const memory = new Map<string, boolean>();
const listeners = new Set<() => void>();

function memoryKey(panel: ExpandablePanel, project: string): string {
  return `${panel}\n${project}`;
}

/** Whether the panel covers the editor in this project. */
export function readPanelExpanded(panel: ExpandablePanel, project: string, storage?: PreferenceStorage): boolean {
  assert(project.length > 0, 'An expanded panel belongs to a project');
  const key = memoryKey(panel, project);
  const known = memory.get(key);
  if (known !== undefined) {
    return known;
  }
  const stored = loadProjectPreference(specFor(panel), project, storage) === true;
  remember(key, { expanded: stored });
  return stored;
}

/** Moves the panel over the editor or back to the side panel, remembers it for the project, and tells every reader. */
export function setPanelExpanded(panel: ExpandablePanel, project: string, place: { readonly expanded: boolean }, storage?: PreferenceStorage): void {
  const { expanded } = place;
  assert(project.length > 0, 'An expanded panel belongs to a project');
  const key = memoryKey(panel, project);
  if (memory.get(key) === expanded) {
    return;
  }
  remember(key, { expanded });
  // Only "expanded" is stored: the side panel is the default, so returning to it forgets the entry.
  if (expanded) {
    saveProjectPreference(specFor(panel), project, true, storage);
  } else {
    forgetProjectPreference(specFor(panel), project, storage);
  }
  for (const listener of [...listeners]) {
    listener();
  }
  assert(memory.get(key) === expanded, 'The panel is where it was moved');
}

/** The panel's place for the project, re-read when any panel moves. */
export function usePanelExpanded(panel: ExpandablePanel, project: string): boolean {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => readPanelExpanded(panel, project),
  );
}

/** Forgets the in-memory copy, so the next read comes from storage again: for tests, as a fresh window would. */
export function resetPanelExpansionMemory(): void {
  memory.clear();
}

function remember(key: string, value: { readonly expanded: boolean }): void {
  const { expanded } = value;
  memory.delete(key);
  memory.set(key, expanded);
  if (memory.size > EXPANSION_MEMORY_MAX) {
    const oldest = memory.keys().next().value;
    assert(oldest !== undefined, 'A full memory has an oldest entry');
    memory.delete(oldest);
  }
  assert(memory.size <= EXPANSION_MEMORY_MAX, 'The in-memory copy stays within its bound');
}

/**
 * Escape leaves an expanded panel only when nothing nearer used it: a menu, a dialog or a field prevents the
 * default, and a text field keeps the key for its own editing.
 */
export function shouldEscapeExpanded(event: { readonly key: string; readonly defaultPrevented: boolean; readonly target: unknown }): boolean {
  if (event.key !== 'Escape' || event.defaultPrevented) {
    return false;
  }
  if (!(event.target instanceof HTMLElement)) {
    return true;
  }
  return !event.target.matches('input, textarea, [contenteditable], [contenteditable] *');
}
