// The renderer's way to save a paste's images into the project. Desktop asks its main process; Studio swaps this module
// for one that asks its server (studio/scripts/shared-source.json).
import { parsePasteImportResults, type PasteImageUse, type PasteImportImage, type PasteImportResult } from '../../shared/properties/pasteImport';

export async function importPastedImages(projectPath: string, use: PasteImageUse, images: readonly PasteImportImage[]): Promise<readonly PasteImportResult[]> {
  const reply: unknown = await window.avb.importPastedImages({ projectPath, use, images: [...images] });
  return parsePasteImportResults(reply);
}
