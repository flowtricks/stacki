// The renderer's side of Settings > Site's Hosting channels: each payload is checked before it is sent, and each reply
// is read at the boundary into a Result whose error keeps main's catalog reference, so a refusal reads in the
// language on screen (as the page rendering channels do, pageRenderingBridge.ts).
import { boolean, record } from '../../shared/core/boundary';
import { err, ok, type Result } from '../../shared/core/result';
import { parseIpcPayload } from '../../shared/ipc/ipcPayloads';
import {
  parseHostingApplied,
  parseHostingFacts,
  parseHostingPlan,
  type HostingApplied,
  type HostingApplyRequest,
  type HostingChange,
  type HostingFacts,
  type HostingPlan,
} from '../../shared/properties/siteHosting';
import { parseSettingsError } from './pageSettingsBridge';

export async function readSiteHosting(projectPath: string): Promise<Result<HostingFacts>> {
  return readReply(await window.avb.readSiteHosting(parseIpcPayload('site:readHosting', { projectPath })), parseHostingFacts);
}

export async function planSiteHosting(projectPath: string, change: HostingChange): Promise<Result<HostingPlan>> {
  return readReply(await window.avb.planSiteHosting(parseIpcPayload('site:planHosting', { projectPath, change })), parseHostingPlan);
}

export async function applySiteHosting(projectPath: string, request: HostingApplyRequest): Promise<Result<HostingApplied>> {
  return readReply(await window.avb.applySiteHosting(parseIpcPayload('site:applyHosting', { projectPath, request })), parseHostingApplied);
}

function readReply<T>(input: unknown, parseValue: (value: unknown) => T): Result<T> {
  const reply = record(input);
  if (boolean(reply['ok'])) {
    return ok(parseValue(reply['value']));
  }
  return err(parseSettingsError(reply['error']));
}
