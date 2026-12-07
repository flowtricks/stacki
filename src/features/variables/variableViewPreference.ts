/*
 * Whether the Variables panel lists its files flat or as a tree of folders, remembered per project the way the
 * Assets panel remembers By folder / All assets (assetScopePreferences.ts): a person's way of looking at the files,
 * so it lives in this app's local storage (projectPreference.ts), never in a tracked `.stacki/` file. Missing, full or
 * blocked storage, or a value this build does not know, reads as the list.
 */
import { useCallback, useState } from 'react';
import { loadProjectPreference, saveProjectPreference, type PreferenceStorage, type ProjectPreferenceSpec } from '../../lib/projectPreference';

export const VARIABLE_VIEWS_KEY = 'stacki.variablesPanel.view';

/** Projects whose choice is remembered; the least recently changed is forgotten first. */
export const VARIABLE_VIEW_PROJECTS_MAX = 50;

export const VARIABLE_VIEWS = ['list', 'tree'] as const;
export type VariableView = (typeof VARIABLE_VIEWS)[number];

export const VARIABLE_VIEW_DEFAULT: VariableView = 'list';

export function isVariableView(input: unknown): input is VariableView {
  return VARIABLE_VIEWS.some((view) => view === input);
}

const SPEC: ProjectPreferenceSpec<VariableView> = {
  storageKey: VARIABLE_VIEWS_KEY,
  projectsMax: VARIABLE_VIEW_PROJECTS_MAX,
  parseValue: (stored) => (isVariableView(stored) ? stored : undefined),
};

/** The project's remembered view, or the list. */
export function loadVariableView(project: string, storage?: PreferenceStorage): VariableView {
  return loadProjectPreference(SPEC, project, storage) ?? VARIABLE_VIEW_DEFAULT;
}

export function saveVariableView(project: string, view: VariableView, storage?: PreferenceStorage): void {
  saveProjectPreference(SPEC, project, view, storage);
}

/** The panel's view, read before the first frame so a remembered tree never draws the list first. */
export function useVariableView(project: string): readonly [VariableView, (next: VariableView) => void] {
  const [view, setView] = useState(() => loadVariableView(project));
  const choose = useCallback(
    (next: VariableView): void => {
      setView(next);
      saveVariableView(project, next);
    },
    [project],
  );
  return [view, choose];
}
