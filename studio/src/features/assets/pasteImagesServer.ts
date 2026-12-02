// A paste's images saved by Studio's server, through the same asset write as an upload (assetStorage.ts: the project's
// asset folders, its allowance and its backing store). The rules for what is fetched and what is saved are Desktop's own
// (electron/lib/pasteImages), and hosted images go through the shared safeFetch (docs/safe-fetch.md).
// The route needs the Assets permission (roles/serverAccess.ts), as an upload does.
import { access } from 'node:fs/promises';
import { importPasteImages, pasteImageFolder, type PasteImageStore } from '../../../vendor/stacki/electron/lib/pasteImages/importImages';
import { safeFetch } from '../../../vendor/stacki/electron/lib/safeFetch/safeFetch';
import { projectFoldersFor } from '../../../vendor/stacki/electron/lib/projectFolders';
import {
  PASTE_IMPORT_LIMITS,
  base64CharsFor,
  parsePasteImportRequest,
  type PasteImageUse,
  type PasteImportResult,
} from '../../../vendor/stacki/shared/properties/pasteImport';
import { saveAsset } from '../storage/assetStorage';
import { safePath } from '../project/projectServer';
import { assetFolderPath } from './assetFolders';
import { readAssetState, saveAssetState } from './assetState';
import { managedAsset } from './assetStateTypes';

/** The largest request: every image's bytes as base64, and their names beside them. */
export const PASTE_REQUEST_BYTES_MAX = base64CharsFor(PASTE_IMPORT_LIMITS.totalBytesMax) + 200_000;

/** Runs one write with no other write to the project beside it. */
type Serialize = <T>(write: () => Promise<T>) => Promise<T>;

function store(root: string, use: PasteImageUse, serialize: Serialize): PasteImageStore {
  return {
    save: async (names, bytes) => {
      const folder = pasteImageFolder(use, projectFoldersFor(root, 'assets'));
      if (folder === undefined) {
        throw new Error('The project has no asset folder for pasted images');
      }
      return serialize(async () => {
        for (const name of names) {
          const file = `${folder}/${name}`;
          managedAsset(file);
          assetFolderPath(root, file);
          if (await exists(root, file)) {
            continue;
          }
          await saveAsset(root, file, bytes);
          const state = await readAssetState(root);
          if (state.deleted.includes(file)) {
            await saveAssetState(root, { ...state, deleted: state.deleted.filter((item) => item !== file) });
          }
          return file;
        }
        throw new Error('Every name tried for a pasted image is taken');
      });
    },
  };
}

async function exists(root: string, file: string): Promise<boolean> {
  try {
    await access(await safePath(root, file));
    return true;
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
      return false;
    }
    throw error;
  }
}

/** The answer to one paste's images, from the request's body. */
export async function importStudioPasteImages(root: string, body: string, serialize: Serialize): Promise<{ readonly results: readonly PasteImportResult[] }> {
  const input: unknown = JSON.parse(body);
  const request = parsePasteImportRequest(input);
  const results = await importPasteImages(request.images, {
    store: store(root, request.use, serialize),
    fetch: safeFetch,
    report: (problem) => console.warn(`Pasted image not saved: ${problem}`),
  });
  return { results };
}
