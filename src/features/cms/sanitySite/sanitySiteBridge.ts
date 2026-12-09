// What the site's own files say about Sanity (shared/properties/sanitySite.ts), from the main process. Desktop
// only: a host without the call (Studio, whose preload has no `sanitySite`) reads as a failure, and the panel then
// shows nothing detected, as for a site without Sanity.
import { parseIpcPayload } from '../../../../shared/ipc/ipcPayloads';
import type { Result } from '../../../../shared/core/result';
import { parseSanitySite, type SanitySite } from '../../../../shared/properties/sanitySite';

export async function readSanitySite(projectPath: string): Promise<Result<SanitySite, string>> {
  const input = parseIpcPayload('cmsConnections:sanitySite', { projectPath });
  try {
    return { ok: true, value: parseSanitySite(await window.avb.sanitySite(input)) };
  } catch (error: unknown) {
    return { ok: false, error: String(error) };
  }
}
