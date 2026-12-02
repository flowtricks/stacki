// Which groups of the Config screen this person keeps open, per project. The first groups (Site and URLs, Build and
// output) start open and every other one folded. A per-viewer convenience in local storage, never in the project;
// its key is Config's own (Site settings remembers its folds under another), and missing, full or blocked storage
// only means the groups start as they first did. A link that asks for one group (Site settings' "All config
// options") opens it, and that opening is kept like any other.
import { useState } from 'react';
import { assert } from '../../../shared/core/assert';
import { CONFIG_GROUPS, OPEN_GROUPS, type ConfigGroupId } from '../../../shared/properties/configOptions/configGroups';
import { loadProjectPreference, saveProjectPreference, type ProjectPreferenceSpec } from '../../lib/projectPreference';

/** The open groups as stored: known groups, none twice, in catalog order. */
export type ConfigOpenGroups = readonly ConfigGroupId[];

/** The stored list of open groups, or undefined when it is not one: every entry a known group, none twice. */
export function parseOpenGroups(stored: unknown): ConfigOpenGroups | undefined {
  if (!Array.isArray(stored)) {
    return undefined;
  }
  // Read as unknowns: `Array.isArray` narrows to `any[]`, which would let an entry through unchecked.
  const entries: readonly unknown[] = stored;
  if (entries.length > CONFIG_GROUPS.length) {
    return undefined;
  }
  const groups: ConfigGroupId[] = [];
  for (const entry of entries) {
    const group = CONFIG_GROUPS.find((each) => each === entry);
    if (group === undefined || groups.includes(group)) {
      return undefined;
    }
    groups.push(group);
  }
  assert(groups.length === entries.length, 'parseOpenGroups: every entry was kept');
  return CONFIG_GROUPS.filter((group) => groups.includes(group));
}

export const CONFIG_FOLDS: ProjectPreferenceSpec<ConfigOpenGroups> = {
  storageKey: 'stacki.config.openGroups',
  projectsMax: 32,
  parseValue: parseOpenGroups,
};

/** The open groups after one fold or unfold, in catalog order. */
export function toggledGroup(open: ConfigOpenGroups, group: ConfigGroupId): ConfigOpenGroups {
  const wasOpen = open.includes(group);
  const next = CONFIG_GROUPS.filter((each) => (each === group ? !wasOpen : open.includes(each)));
  assert(next.includes(group) !== wasOpen, 'toggledGroup: the group changes');
  assert(next.length <= CONFIG_GROUPS.length, 'toggledGroup: at most every group is open');
  return next;
}

/** The groups to draw open at first: the remembered ones (else the first groups), with the one a link asked for. */
export function firstOpenGroups(remembered: ConfigOpenGroups | undefined, focused: ConfigGroupId | undefined): ConfigOpenGroups {
  const open = remembered ?? CONFIG_GROUPS.filter((group) => OPEN_GROUPS.includes(group));
  return focused === undefined || open.includes(focused) ? open : toggledGroup(open, focused);
}

export function useConfigFolds(
  project: string,
  focused: ConfigGroupId | undefined,
): { readonly open: ConfigOpenGroups; readonly toggle: (group: ConfigGroupId) => void } {
  const [open, setOpen] = useState<ConfigOpenGroups>(() => firstOpenGroups(loadProjectPreference(CONFIG_FOLDS, project), focused));
  return {
    open,
    toggle: (group) => {
      // From the latest state, so two toggles in one event do not undo each other. Saving twice (a strict-mode
      // second call) writes the same value.
      setOpen((previous) => {
        const next = toggledGroup(previous, group);
        saveProjectPreference(CONFIG_FOLDS, project, next);
        return next;
      });
    },
  };
}
