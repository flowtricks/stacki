// Who may do what with a CMS source, by the project's existing role features (plan decision 4). Adding, changing
// or removing a source writes src/content.config.ts and loader files, so it is CMS settings work: `settings:cms`.
// Reading, refreshing and editing rows is CMS work: `panel:cms`. No new feature id: older Desktop and Studio builds
// refuse a roles file that names one they do not know, which would lock every member out.
import { assert } from '../../core/assert';
import { can, type RoleView, type StaticAccessFeature } from '../projectRoles';

export const SOURCE_CHANGE_FEATURE = 'settings:cms' satisfies StaticAccessFeature;
export const SOURCE_USE_FEATURE = 'panel:cms' satisfies StaticAccessFeature;

/** Whether the role may add, change or remove a source (the Add source menu, a source's settings). */
export function canChangeSources(role: RoleView): boolean {
  assert(role.id.length > 0, 'A source permission is asked of a resolved role');
  // Changing sources needs both: a person who cannot open the CMS could not see what their change did.
  if (can(role, SOURCE_CHANGE_FEATURE)) {
    return can(role, SOURCE_USE_FEATURE);
  }
  return false;
}

/** Whether the role may see a source's rows and refresh them. */
export function canUseSources(role: RoleView): boolean {
  return can(role, SOURCE_USE_FEATURE);
}
