// The project's formatting beside `code:format` (shared/ipc/formatting.ts, docs/formatting.md): which formatter it uses
// and its code style (`format:info`), and "Add Astro support to Prettier" (`format:addAstroSupport`). Each payload is
// parsed before it is sent and each reply before a component sees it. Desktop only: Studio runs no formatter.
import { parseIpcPayload } from '../../shared/ipc/ipcPayloads';
import { parseAstroSupportReply, parseFormatInfo, type AstroSupportReply, type FormatInfo } from '../../shared/ipc/formatting';

export async function readFormatInfo(projectPath: string): Promise<FormatInfo> {
  const payload = parseIpcPayload('format:info', { projectPath });
  return parseFormatInfo(await window.avb.formatInfo(payload));
}

/** Installs Prettier's Astro plugin and registers it in the project's config. */
export async function addAstroSupport(projectPath: string): Promise<AstroSupportReply> {
  const payload = parseIpcPayload('format:addAstroSupport', { projectPath });
  return parseAstroSupportReply(await window.avb.addAstroSupport(payload));
}
