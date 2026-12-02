/*
 * Whether the Assets panel shows one folder at a time or every asset in one grid, and the All assets grid's
 * type filter, remembered per project. Like the view and the sort (assetViewPreferences.ts) they are a person's
 * way of looking at the files, so they live in this app's local storage, never in a tracked `.stacki/` file.
 *
 * Kept apart from the view and sort so a build that knows only those reads its own key unchanged. Stored as
 * a short list of [project, choice] pairs (projectPreference.ts): parsed like any input, bounded by project
 * count, and missing, full or blocked storage falls back to the folder view without stopping the panel.
 */
import { useCallback, useState } from 'react';
import { loadProjectPreference, saveProjectPreference, type PreferenceStorage, type ProjectPreferenceSpec } from '../../lib/projectPreference';
import { ASSET_KIND_FILTER_DEFAULT, isAssetKindFilter, type AssetKindFilter } from './assetKinds';

export const ASSET_SCOPES_KEY = 'stacki.assetsPanel.scope';

/** Projects whose choice is remembered; the least recently changed is forgotten first. */
export const ASSET_SCOPE_PROJECTS_MAX = 50;

export const ASSET_SCOPES = ['folders', 'all'] as const;
export type AssetScope = (typeof ASSET_SCOPES)[number];

export interface AssetScopeChoice {
  readonly scope: AssetScope;
  readonly kind: AssetKindFilter;
}

export const ASSET_SCOPE_CHOICE_DEFAULT: AssetScopeChoice = { scope: 'folders', kind: ASSET_KIND_FILTER_DEFAULT };

export function isAssetScope(input: unknown): input is AssetScope {
  return ASSET_SCOPES.some((scope) => scope === input);
}

function parseScopeChoice(stored: unknown): AssetScopeChoice | undefined {
  if (typeof stored !== 'object' || stored === null) {
    return undefined;
  }
  const scope: unknown = Reflect.get(stored, 'scope');
  const kind: unknown = Reflect.get(stored, 'kind');
  if (!isAssetScope(scope)) {
    return undefined;
  }
  // A filter this build does not know falls back to every kind, keeping the scope.
  return { scope, kind: isAssetKindFilter(kind) ? kind : ASSET_KIND_FILTER_DEFAULT };
}

const SPEC: ProjectPreferenceSpec<AssetScopeChoice> = { storageKey: ASSET_SCOPES_KEY, projectsMax: ASSET_SCOPE_PROJECTS_MAX, parseValue: parseScopeChoice };

/** The project's remembered choice, or the folder view with every kind. */
export function loadAssetScopeChoice(project: string, storage?: PreferenceStorage): AssetScopeChoice {
  return loadProjectPreference(SPEC, project, storage) ?? ASSET_SCOPE_CHOICE_DEFAULT;
}

export function saveAssetScopeChoice(project: string, choice: AssetScopeChoice, storage?: PreferenceStorage): void {
  saveProjectPreference(SPEC, project, choice, storage);
}

/** The panel's scope and filter, read before the first frame so the panel never draws the folder view first. */
export function useAssetScopeChoice(project: string): readonly [AssetScopeChoice, (next: AssetScopeChoice) => void] {
  const [choice, setChoice] = useState(() => loadAssetScopeChoice(project));
  const choose = useCallback(
    (next: AssetScopeChoice): void => {
      setChoice(next);
      saveAssetScopeChoice(project, next);
    },
    [project],
  );
  return [choice, choose];
}
