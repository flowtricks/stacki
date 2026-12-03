// Desktop's formatting host (shared/ipc/formatting.ts, docs/formatting.md): each payload parsed before it is sent,
// each reply parsed before an editor sees it. Studio maps this module to its own (studio/scripts/shared-source.json),
// which answers that formatting runs in the Stacki app.
import { parseIpcPayload } from '../../shared/ipc/ipcPayloads';
import {
  parseAstroSupportReply,
  parseFormatInfo,
  parseFormatTextReply,
  type AstroSupportReply,
  type FormatInfo,
  type FormatTextReply,
} from '../../shared/ipc/formatting';
import type { ExplorerPath } from '../../shared/ipc/fileExplorer';

/** Whether this host can run a project's formatter at all. */
export const CODE_FORMAT_HOSTED = true;

export async function formatProjectText(projectPath: string, path: ExplorerPath, text: string): Promise<FormatTextReply> {
  const payload = parseIpcPayload('format:text', { projectPath, path, text });
  return parseFormatTextReply(await window.avb.formatText(payload));
}

/** Installs Prettier's Astro plugin and registers it in the project's config (docs/formatting.md, "Astro files"). */
export async function addAstroSupport(projectPath: string): Promise<AstroSupportReply> {
  const payload = parseIpcPayload('format:addAstroSupport', { projectPath });
  return parseAstroSupportReply(await window.avb.addAstroSupport(payload));
}

/** The project's formatting, or undefined where the host has none to give. */
export async function readFormatInfo(projectPath: string): Promise<FormatInfo | undefined> {
  const payload = parseIpcPayload('format:info', { projectPath });
  return parseFormatInfo(await window.avb.formatInfo(payload));
}
