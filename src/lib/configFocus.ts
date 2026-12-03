// Opening Settings > Config at one group (robots.txt's "Set address" opens it at "Site and URLs", where the web
// address is set). Features may not import each other, so the request waits here, below both: the link
// leaves the group and opens the view; the Config screen takes it once when it draws, opens that group and
// scrolls to it. One pending request at most; a newer one replaces it.
import { CONFIG_GROUPS, type ConfigGroupId } from '../../shared/properties/configOptions/configGroups';
import { requestSettingsSection } from './settingsSections';

let pending: ConfigGroupId | undefined;

export function requestConfigGroup(group: ConfigGroupId): void {
  pending = CONFIG_GROUPS.find((each) => each === group);
  requestSettingsSection('config');
}

/** The group a link asked for, once; undefined when none is waiting. */
export function takeConfigGroup(): ConfigGroupId | undefined {
  const group = pending;
  pending = undefined;
  return group;
}
