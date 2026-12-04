// Formatting a code editor's text with the project's own formatter (shared/ipc/codeIntel.ts, `code:format`): the payload
// is parsed before it is sent and the reply before an editor sees it. Used by the Files editor and the Code panel.
import type { ExplorerPath } from '../../shared/ipc/fileExplorer';
import { parseCodeFormatReply, type CodeFormatReply } from '../../shared/ipc/codeIntel';
import { parseIpcPayload } from '../../shared/ipc/ipcPayloads';

/** The editor's text formatted by the project's own Prettier, or why it is not. */
export async function formatFileText(projectPath: string, path: ExplorerPath, text: string): Promise<CodeFormatReply> {
  const payload = parseIpcPayload('code:format', { projectPath, path, text });
  return parseCodeFormatReply(await window.avb.codeFormat(payload));
}
