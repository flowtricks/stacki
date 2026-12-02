// Desktop's door for the Site settings screen: each request is checked before it leaves and each reply parsed
// before use.
import { parseIpcPayload } from '../../shared/ipc/ipcPayloads';
import {
  parseSiteChanged,
  parseSitePlan,
  parseSiteResult,
  parseSiteSettingsState,
  parseSiteSource,
} from '../../shared/properties/siteSettings/siteSettingsReplies';
import type { ConfigGroupId } from '../../shared/properties/configOptions/configGroups';
import type { SiteAccess, SiteSettingsHost, SiteUndo } from '../lib/siteSettingsHost';
import { onWindowReturn } from '../lib/windowReturn';

export function desktopSiteSettingsHost(options: {
  readonly projectPath: string;
  readonly access: SiteAccess;
  readonly record: (step: SiteUndo) => void;
  readonly openFile: ((file: string) => void) | undefined;
  readonly openView: (view: 'redirects' | 'packages') => void;
  readonly openConfig: ((group: ConfigGroupId) => void) | undefined;
}): SiteSettingsHost {
  const { projectPath } = options;
  return {
    project: projectPath,
    access: options.access,
    record: options.record,
    openFile: options.openFile,
    openView: options.openView,
    ...(options.openConfig === undefined ? {} : { openConfig: options.openConfig }),
    read: async () => parseSiteResult(await window.avb.readSiteSettings(parseIpcPayload('site:read', { projectPath })), parseSiteSettingsState),
    preview: async (request) => parseSiteResult(await window.avb.previewSiteSettings(parseIpcPayload('site:preview', { projectPath, request })), parseSitePlan),
    change: async (request) => parseSiteResult(await window.avb.changeSiteSettings(parseIpcPayload('site:change', { projectPath, request })), parseSiteChanged),
    revert: async (request) => parseSiteResult(await window.avb.revertSiteSettings(parseIpcPayload('site:revert', { projectPath, request })), parseSiteChanged),
    readSource: async () => parseSiteResult(await window.avb.readSiteSource(parseIpcPayload('site:readSource', { projectPath })), parseSiteSource),
    saveSource: async (request) =>
      parseSiteResult(await window.avb.saveSiteSource(parseIpcPayload('site:saveSource', { projectPath, request })), parseSiteChanged),
    // Files edited outside the app show when its window is focused again.
    watch: onWindowReturn,
  };
}
