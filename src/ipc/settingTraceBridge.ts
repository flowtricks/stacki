// Desktop's door for tracing a setting to its source: each request is checked before it leaves and each reply
// parsed before use.
import { parseIpcPayload } from '../../shared/ipc/ipcPayloads';
import { parseLiteralChanged, parseLiteralPlan, parseSettingTrace, parseTraceResult } from '../../shared/properties/settingTrace/settingTraceReplies';
import type { CodeReveal } from '../lib/codeReveal';
import type { SettingTraceHost, SettingTraceUndo } from '../lib/settingTraceHost';
import { onWindowReturn } from '../lib/windowReturn';

export function desktopSettingTraceHost(options: {
  readonly projectPath: string;
  readonly open: (file: string, at: CodeReveal | undefined) => void;
  readonly record: (step: SettingTraceUndo) => void;
  readonly notify: (message: string) => void;
}): SettingTraceHost {
  const { projectPath } = options;
  return {
    trace: async (path) =>
      parseTraceResult(await window.avb.traceSetting(parseIpcPayload('trace:read', { projectPath, request: { path } })), parseSettingTrace),
    preview: async (request) =>
      parseTraceResult(await window.avb.previewTracedLiteral(parseIpcPayload('trace:preview', { projectPath, request })), parseLiteralPlan),
    change: async (request) =>
      parseTraceResult(await window.avb.changeTracedLiteral(parseIpcPayload('trace:change', { projectPath, request })), parseLiteralChanged),
    revert: async (request) =>
      parseTraceResult(await window.avb.revertTracedLiteral(parseIpcPayload('trace:revert', { projectPath, request })), parseLiteralChanged),
    open: options.open,
    record: options.record,
    notify: options.notify,
    // Files edited outside the app show when its window is focused again.
    watch: onWindowReturn,
  };
}
