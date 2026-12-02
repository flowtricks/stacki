// The renderer's side of Settings > Site's Add-ons channels: each payload is checked before it is sent, and each reply
// is read at the boundary into a Result whose error keeps main's catalog reference (as siteHostingBridge.ts does).
import { boolean, record } from '../../shared/core/boundary';
import { err, ok, type Result } from '../../shared/core/result';
import { parseIpcPayload } from '../../shared/ipc/ipcPayloads';
import {
  parseIntegrationApplied,
  parseIntegrationPlan,
  parseIntegrationsView,
  type IntegrationApplied,
  type IntegrationApplyRequest,
  type IntegrationEdit,
  type IntegrationPlan,
  type IntegrationsView,
} from '../../shared/properties/siteIntegrations';
import { parseSettingsError } from './pageSettingsBridge';

export async function readSiteIntegrations(projectPath: string): Promise<Result<IntegrationsView>> {
  return readReply(await window.avb.readSiteIntegrations(parseIpcPayload('site:readIntegrations', { projectPath })), parseIntegrationsView);
}

export async function planSiteIntegration(projectPath: string, edit: IntegrationEdit): Promise<Result<IntegrationPlan>> {
  return readReply(await window.avb.planSiteIntegration(parseIpcPayload('site:planIntegration', { projectPath, edit })), parseIntegrationPlan);
}

export async function applySiteIntegration(projectPath: string, request: IntegrationApplyRequest): Promise<Result<IntegrationApplied>> {
  return readReply(await window.avb.applySiteIntegration(parseIpcPayload('site:applyIntegration', { projectPath, request })), parseIntegrationApplied);
}

function readReply<T>(input: unknown, parseValue: (value: unknown) => T): Result<T> {
  const reply = record(input);
  if (boolean(reply['ok'])) {
    return ok(parseValue(reply['value']));
  }
  return err(parseSettingsError(reply['error']));
}
