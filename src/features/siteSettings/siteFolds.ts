// Which folded groups of the Site screen this person keeps open, per project. A per-viewer convenience in local
// storage, never in the project; missing, full or blocked storage only means both groups start folded again.
import { useState } from 'react';
import { loadProjectPreference, saveProjectPreference, type ProjectPreferenceSpec } from '../../lib/projectPreference';

export interface SiteFolds {
  readonly more: boolean;
  readonly hosting: boolean;
}

const FOLDED: SiteFolds = { more: false, hosting: false };

const FOLDS: ProjectPreferenceSpec<SiteFolds> = {
  storageKey: 'stacki.site.openGroups',
  projectsMax: 32,
  parseValue: (stored) => {
    if (typeof stored !== 'object' || stored === null) {
      return undefined;
    }
    const more: unknown = Reflect.get(stored, 'more');
    const hosting: unknown = Reflect.get(stored, 'hosting');
    if (typeof more !== 'boolean') {
      return undefined;
    }
    return typeof hosting === 'boolean' ? { more, hosting } : undefined;
  },
};

export function useSiteFolds(project: string): { readonly folds: SiteFolds; readonly toggle: (group: keyof SiteFolds) => void } {
  const [folds, setFolds] = useState<SiteFolds>(() => loadProjectPreference(FOLDS, project) ?? FOLDED);
  return {
    folds,
    toggle: (group) => {
      // From the latest state, so two toggles in one event do not undo each other. Saving twice (a strict-mode
      // second call) writes the same value.
      setFolds((previous) => {
        const next = { ...previous, [group]: !previous[group] };
        saveProjectPreference(FOLDS, project, next);
        return next;
      });
    },
  };
}
