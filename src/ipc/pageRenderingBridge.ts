// The renderer's side of a page's rendering channels: each payload is checked before it is sent, and each reply is
// read at the boundary into a Result whose error keeps main's catalog reference, so a refusal reads in the
// language on screen.
import { boolean, record } from '../../shared/core/boundary';
import { err, ok, type Result } from '../../shared/core/result';
import { parseIpcPayload } from '../../shared/ipc/ipcPayloads';
import { parseAdapterPlan, type AdapterPlan } from '../../shared/properties/adapterPlan';
import type { RenderingAdapter, RenderingMode } from '../../shared/properties/pageRendering';
import { parsePageSettingsApplied, type PageSettingsApplied } from '../../shared/properties/pageSettings';
import { parseSettingsError } from './pageSettingsBridge';

export async function setPageRendering(projectPath: string, page: string, mode: RenderingMode): Promise<Result<PageSettingsApplied>> {
  const payload = parseIpcPayload('page:setRendering', { projectPath, page, mode });
  return readReply(await window.avb.setPageRendering(payload), parsePageSettingsApplied);
}

export async function planRenderingAdapter(projectPath: string, page: string, adapter: RenderingAdapter | undefined): Promise<Result<AdapterPlan>> {
  const payload = parseIpcPayload('page:planAdapter', { projectPath, page, adapter });
  return readReply(await window.avb.planRenderingAdapter(payload), parseAdapterPlan);
}

export async function addRenderingAdapter(projectPath: string, page: string, adapter: RenderingAdapter): Promise<Result<PageSettingsApplied>> {
  const payload = parseIpcPayload('page:addAdapter', { projectPath, page, adapter });
  return readReply(await window.avb.addRenderingAdapter(payload), parsePageSettingsApplied);
}

function readReply<T>(input: unknown, parseValue: (value: unknown) => T): Result<T> {
  const reply = record(input);
  if (boolean(reply['ok'])) {
    return ok(parseValue(reply['value']));
  }
  return err(parseSettingsError(reply['error']));
}
