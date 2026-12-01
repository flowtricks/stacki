// How hosted Studio holds the files the robots.txt and sitemap editors write, so a change is shared, kept
// across restarts and published like any other. A file collaborators can open (the sitemap settings file, an
// endpoint) goes through its shared room. A public robots.txt or sitemap is kept as an upload is: in draft
// storage until it is published, and listed as deleted when an undo removes it, so publishing removes it too.
import { readFile, rm, stat, writeFile } from 'node:fs/promises';
import type { SeoFilePort } from '../../../vendor/stacki/electron/project/seo/seoStore';
import { UnreadableFileError } from '../../../vendor/stacki/electron/project/seo/seoStore';
import { projectFilePort } from '../../../vendor/stacki/electron/project/seo/seoService';
import { filePath, supportedSource } from '../../shared/validation';
import { readAssetState, saveAssetState } from '../assets/assetState';
import { searchFile } from '../assets/assetStateTypes';
import type { createRooms } from '../collaboration/rooms';
import { preparePath, safePath } from '../project/projectServer';
import { forgetAsset, storeUpload } from '../storage/assetStorage';

type Rooms = ReturnType<typeof createRooms>;

// Publishing takes src/ and public/ (publishSource.ts): anything else would be edited here and never published.
export function studioCanSave(file: string): boolean {
  try {
    filePath(file);
  } catch {
    return searchFile(file);
  }
  return file.startsWith('src/') || file.startsWith('public/');
}

async function exists(root: string, file: string): Promise<boolean> {
  try {
    await stat(await safePath(root, file));
    return true;
  } catch (error: unknown) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
      return false;
    }
    throw error;
  }
}

// An upload is no longer deleted once a file of its name exists again.
async function markDeleted(root: string, file: string, deleted: boolean): Promise<void> {
  const state = await readAssetState(root);
  const others = state.deleted.filter((each) => each !== file);
  if (deleted || others.length !== state.deleted.length) {
    await saveAssetState(root, { ...state, deleted: deleted ? [...others, file] : others });
  }
}

async function writeShared(root: string, rooms: Rooms, file: string, text: string): Promise<void> {
  if (!(await exists(root, file))) {
    // Exclusive creation never replaces a file another writer has just made.
    await writeFile(await preparePath(root, file), text, { flag: 'wx' });
    return;
  }
  const room = await rooms.get(file);
  await room.setSource(text);
  await room.persist();
}

export function studioSeoPort(root: string, rooms: Rooms): SeoFilePort {
  const disk = projectFilePort(root);
  return {
    read: async (file) => {
      if (!studioCanSave(file) || searchFile(file) || !supportedSource(file)) {
        return disk.read(file);
      }
      return (await exists(root, file)) ? rooms.read(file) : undefined;
    },
    write: async (file, text) => {
      if (!studioCanSave(file)) {
        throw new UnreadableFileError(file);
      }
      if (searchFile(file)) {
        if (text === undefined) {
          await markDeleted(root, file, true);
          await forgetAsset(root, file);
          await rm(await safePath(root, file), { force: true });
        } else {
          await markDeleted(root, file, false);
          await storeUpload(root, file, Buffer.from(text, 'utf8'));
          // A robots.txt is served as written; re-reading it proves the write landed.
          await readFile(await safePath(root, file));
        }
        return;
      }
      if (text === undefined) {
        await rooms.remove(file);
        await rm(await safePath(root, file), { force: true });
        return;
      }
      if (supportedSource(file)) {
        await writeShared(root, rooms, file, text);
        return;
      }
      await writeFile(await preparePath(root, file), text);
    },
  };
}
