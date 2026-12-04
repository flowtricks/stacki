// Desktop's door for the Redirects screen: each request is checked before it leaves and each reply parsed before
// use.
import { parseIpcPayload } from '../../shared/ipc/ipcPayloads';
import {
  parseRedirectsChanged,
  parseRedirectsPlan,
  parseRedirectsResult,
  parseRedirectsSource,
  parseRedirectsState,
} from '../../shared/properties/redirects/redirectsReplies';
import type { RedirectsAccess, RedirectsHost } from '../lib/redirectsHost';
import type { SettingsUndo } from '../lib/settingsSteps';
import { onWindowReturn } from '../lib/windowReturn';

export function desktopRedirectsHost(options: {
  readonly projectPath: string;
  readonly access: RedirectsAccess;
  readonly record: (step: SettingsUndo) => void;
  readonly openFile: ((file: string) => void) | undefined;
  readonly undo: (() => Promise<void>) | undefined;
  readonly openAstroOptions: (() => void) | undefined;
}): RedirectsHost {
  const { projectPath } = options;
  return {
    project: projectPath,
    access: options.access,
    record: options.record,
    openFile: options.openFile,
    undo: options.undo,
    openAstroOptions: options.openAstroOptions,
    read: async () => parseRedirectsResult(await window.avb.readRedirects(parseIpcPayload('redirects:read', { projectPath })), parseRedirectsState),
    preview: async (request) =>
      parseRedirectsResult(await window.avb.previewRedirects(parseIpcPayload('redirects:preview', { projectPath, request })), parseRedirectsPlan),
    change: async (request) =>
      parseRedirectsResult(await window.avb.changeRedirects(parseIpcPayload('redirects:change', { projectPath, request })), parseRedirectsChanged),
    revert: async (request) =>
      parseRedirectsResult(await window.avb.revertRedirects(parseIpcPayload('redirects:revert', { projectPath, request })), parseRedirectsChanged),
    readSource: async () =>
      parseRedirectsResult(await window.avb.readRedirectsSource(parseIpcPayload('redirects:readSource', { projectPath })), parseRedirectsSource),
    saveSource: async (request) =>
      parseRedirectsResult(await window.avb.saveRedirectsSource(parseIpcPayload('redirects:saveSource', { projectPath, request })), parseRedirectsChanged),
    watch: onWindowReturn,
  };
}
