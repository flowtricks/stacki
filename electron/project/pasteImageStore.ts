// Where Desktop saves a paste's images: among the project's asset folders, each under a name no file has. The bytes are
// checked as a raster image before they come here (importImages.ts), so only media is ever written under src/.
import * as fs from 'node:fs';
import * as path from 'node:path';
import { assert } from '../../shared/core/assert';
import type { PasteImageUse } from '../../shared/properties/pasteImport';
import { pasteImageFolder, type PasteImageStore } from '../lib/pasteImages/importImages';
import { projectFoldersFor } from '../lib/projectFolders';
import { isPathWithin } from '../lib/platform';
import { toPosix } from '../lib/mainHelpers';
import { assetAbs, assetWriteRefusal } from './assetFiles';

export function projectPasteImageStore(projectPath: string, use: PasteImageUse, noteWrite: () => void): PasteImageStore {
  return {
    save: async (names, bytes) => {
      const folder = pasteImageFolder(use, projectFoldersFor(projectPath, 'assets'));
      if (folder === undefined) {
        throw new Error('The project has no asset folder for pasted images');
      }
      for (const name of names) {
        const target = assetAbs(projectPath, `${folder}/${name}`);
        const relative = toPosix(path.relative(path.resolve(projectPath), target));
        assert(assetWriteRefusal(relative) === undefined, 'A pasted image is media');
        const directory = path.dirname(target);
        await fs.promises.mkdir(directory, { recursive: true });
        // A folder that is a link out of the project takes nothing.
        if (!isPathWithin(await fs.promises.realpath(projectPath), await fs.promises.realpath(directory))) {
          throw new Error('The asset folder leads outside the project');
        }
        try {
          noteWrite();
          // `wx` creates the file or fails: no file already there is ever written over.
          await fs.promises.writeFile(target, bytes, { flag: 'wx' });
          return relative;
        } catch (error: unknown) {
          if (!(error instanceof Error && 'code' in error && error.code === 'EEXIST')) {
            throw error;
          }
        }
      }
      throw new Error('Every name tried for a pasted image is taken');
    },
  };
}
