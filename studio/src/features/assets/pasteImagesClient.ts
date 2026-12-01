// Studio's stand-in for the renderer's paste images bridge (scripts/shared-source.json): the server saves a paste's
// images, as the role of the person signed in allows.
import {
  parsePasteImportResults,
  type PasteImageUse,
  type PasteImportImage,
  type PasteImportResult,
} from '../../../vendor/stacki/shared/properties/pasteImport';
import { request } from '../project/projectClient';

export async function importPastedImages(_projectPath: string, use: PasteImageUse, images: readonly PasteImportImage[]): Promise<readonly PasteImportResult[]> {
  const reply: unknown = await request('/studio/api/paste-images', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ use, images }),
  });
  const results = parsePasteImportResults(reply);
  if (results.some((result) => result.path !== undefined)) {
    window.dispatchEvent(new Event('studio:assets-changed'));
  }
  return results;
}
