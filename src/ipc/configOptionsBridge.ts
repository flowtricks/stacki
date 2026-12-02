// Desktop's door for the Config screen: each request is checked before it leaves and each reply parsed before use.
import { parseIpcPayload } from '../../shared/ipc/ipcPayloads';
import {
  parseConfigChanged,
  parseConfigOptionsState,
  parseConfigPlan,
  parseConfigResult,
  parseConfigSource,
} from '../../shared/properties/configOptions/configOptionsReplies';
import type { ConfigAccess, ConfigOptionsHost, ConfigOtherView, ConfigUndo } from '../lib/configOptionsHost';
import { onWindowReturn } from '../lib/windowReturn';
import type { CodeReveal } from '../lib/codeReveal';

export function desktopConfigOptionsHost(options: {
  readonly projectPath: string;
  readonly access: ConfigAccess;
  readonly record: (step: ConfigUndo) => void;
  readonly openFile: ((file: string, at?: CodeReveal) => void) | undefined;
  readonly openView: (view: ConfigOtherView) => void;
}): ConfigOptionsHost {
  const { projectPath } = options;
  return {
    project: projectPath,
    access: options.access,
    record: options.record,
    openFile: options.openFile,
    openView: options.openView,
    read: async () => parseConfigResult(await window.avb.readConfigOptions(parseIpcPayload('config:read', { projectPath })), parseConfigOptionsState),
    preview: async (request) =>
      parseConfigResult(await window.avb.previewConfigOptions(parseIpcPayload('config:preview', { projectPath, request })), parseConfigPlan),
    change: async (request) =>
      parseConfigResult(await window.avb.changeConfigOptions(parseIpcPayload('config:change', { projectPath, request })), parseConfigChanged),
    revert: async (request) =>
      parseConfigResult(await window.avb.revertConfigOptions(parseIpcPayload('config:revert', { projectPath, request })), parseConfigChanged),
    readSource: async () => parseConfigResult(await window.avb.readConfigSource(parseIpcPayload('config:readSource', { projectPath })), parseConfigSource),
    saveSource: async (request) =>
      parseConfigResult(await window.avb.saveConfigSource(parseIpcPayload('config:saveSource', { projectPath, request })), parseConfigChanged),
    // Files edited outside the app show when its window is focused again.
    watch: onWindowReturn,
  };
}
