// Media hosting over IPC: connect, list and remove hosts, and browse and change
// one host's folders from the Assets panel. Keys come in once, with a save, and
// never go back out: every reply is the public half of a connection, or a
// listing read with its keys here. Every network call runs in this process.

import path from 'node:path';
import fs, { realpathSync } from 'node:fs';
import type { MainHost } from './mainHost';
import type { MediaConnectionStore } from '../content/media/mediaConnectionStore';
import type { MediaConnection, MediaConnectionDraft, MediaResult, MediaSaveResult } from '../../shared/properties/mediaHosting';
import type { MediaListing } from '../../shared/properties/mediaHosting';
import { assert } from '../../shared/core/assert';
import { parseMediaConnection } from '../../shared/properties/mediaHosting';
import { MEDIA_HTTP_LIMITS, type MediaFetch } from '../content/media/mediaHttp';
import { mediaService, type MediaService, type UploadFile } from '../content/media/mediaService';
import { storeFor } from '../content/media/mediaStore';
import { accountConnectionDraft, discoverMediaAccounts } from '../content/media/mediaAccounts';
import { videoUploadTicketFor } from '../content/media/bunnyStreamUpload';
import { translateMain } from '../lib/mainLocale';
import type { MessageRef } from '../../shared/core/i18n/messageReference';
import { DescribedError } from '../../shared/properties/describedError';

const failureMessageCharsMax = 900;

export function registerMediaHostingHandlers(
  host: Pick<MainHost, 'ipcMain' | 'assertInProject' | 'showOpenDialog'>,
  store: MediaConnectionStore,
  fetcher: MediaFetch = (url, init) => fetch(url, init),
): void {
  // The open project only, by its real path: connections are keyed by it.
  const root = (projectPath: string) => {
    const canonical = realpathSync(projectPath);
    host.assertInProject(path.join(canonical, 'package.json'));
    return canonical;
  };
  const options = { fetch: fetcher, now: () => new Date() };
  // One saved connection with its keys, decrypted for this request only.
  const savedConnection = (projectPath: string, connectionId: string) => {
    const saved = store.connection(root(projectPath), connectionId);
    if (saved === undefined) {
      throw new Error('This media connection was removed. Connect it again in the Assets panel.');
    }
    const secret = saved.secret;
    if (secret === undefined) {
      throw new Error('Stacki could not read this connection’s keys. Connect it again in the Assets panel.');
    }
    return { connection: saved.connection, secret };
  };
  const service = (projectPath: string, connectionId: string): MediaService => {
    const saved = savedConnection(projectPath, connectionId);
    return mediaService(storeFor(saved.connection, saved.secret, options));
  };
  const { ipcMain } = host;
  ipcMain.handle('mediaHosting:connections', (_event, input) => store.list(root(input.projectPath)));
  // A connection is tried before it is kept, so a typo shows now, not at first use.
  const trySave = async (projectPath: string, draft: MediaConnectionDraft): Promise<MediaSaveResult> => {
    const project = root(projectPath);
    const tried = await attempt(() => mediaService(storeFor(publicFields(draft), draft.secret, options)).list(''));
    if (!tried.ok) {
      return { ok: false, message: tried.message };
    }
    const saved = attemptSync(() => store.save(project, draft));
    return saved.ok ? { ok: true, list: store.list(project) } : { ok: false, message: saved.message };
  };
  ipcMain.handle('mediaHosting:save', (_event, input) => trySave(input.projectPath, input.draft));
  // "Connect with Cloudflare / Bunny": the pasted account key finds what to
  // choose from, then derives the chosen connection's keys (mediaAccounts.ts).
  ipcMain.handle('mediaHosting:discover', (_event, input) => {
    root(input.projectPath);
    return attempt(() => discoverMediaAccounts(fetcher, input.key));
  });
  ipcMain.handle('mediaHosting:connectAccount', async (_event, input): Promise<MediaSaveResult> => {
    const draft = await attempt(() => accountConnectionDraft(fetcher, input.connect));
    return draft.ok ? trySave(input.projectPath, draft.value) : { ok: false, message: draft.message };
  });
  ipcMain.handle('mediaHosting:remove', (_event, input) => {
    const project = root(input.projectPath);
    store.remove(project, input.id);
    return store.list(project);
  });
  ipcMain.handle('mediaHosting:list', (_event, input) => attempt(() => service(input.projectPath, input.connectionId).list(input.folder)));
  ipcMain.handle('mediaHosting:createFolder', (_event, input) =>
    attempt(() => service(input.projectPath, input.connectionId).createFolder(input.folder, input.name)),
  );
  ipcMain.handle('mediaHosting:rename', (_event, input) =>
    attempt(() => service(input.projectPath, input.connectionId).rename(input.folder, { entry: input.entry, from: input.from, to: input.to })),
  );
  ipcMain.handle('mediaHosting:delete', (_event, input) =>
    attempt(() => service(input.projectPath, input.connectionId).remove(input.folder, { entry: input.entry, name: input.name })),
  );
  // A video field's upload: the video is made and its upload signed here; the renderer sends the file to Bunny itself.
  ipcMain.handle('mediaHosting:videoUpload', (_event, input) =>
    attempt(() => {
      const saved = savedConnection(input.projectPath, input.connectionId);
      return videoUploadTicketFor(saved.connection, saved.secret, { ...options, title: input.title });
    }),
  );
  ipcMain.handle('mediaHosting:reorder', (_event, input) => attempt(() => service(input.projectPath, input.connectionId).reorder(input.folder, input.order)));
  // Files dropped from the system: their paths, read here.
  ipcMain.handle('mediaHosting:upload', (_event, input) =>
    attempt(() => uploadPaths(service(input.projectPath, input.connectionId), input.folder, input.filePaths)),
  );
  // A replacement keeps the file's key, so its public URL and every link to it stay.
  ipcMain.handle('mediaHosting:replace', (_event, input) =>
    attempt(async () => {
      const target = service(input.projectPath, input.connectionId);
      const picked = await host.showOpenDialog({ title: translateMain('dialog.open.replace.title', { name: input.name }), properties: ['openFile'] });
      const file = picked.filePaths[0];
      if (picked.canceled || file === undefined) {
        return undefined;
      }
      const [upload] = readUploads([file]);
      if (upload === undefined) {
        throw new Error('The chosen file could not be read.');
      }
      return target.replace(input.folder, input.name, upload);
    }),
  );
  // The person picks the files in the system dialog; a cancel is no listing, not a failure.
  ipcMain.handle('mediaHosting:pickUpload', (_event, input) =>
    attempt(async () => {
      const target = service(input.projectPath, input.connectionId);
      const picked = await host.showOpenDialog({ title: translateMain('dialog.open.mediaUpload.title'), properties: ['openFile', 'multiSelections'] });
      if (picked.canceled || picked.filePaths.length === 0) {
        return undefined;
      }
      return uploadPaths(target, input.folder, picked.filePaths);
    }),
  );
}

// The public half of a draft, with a placeholder id, to try it before saving.
function publicFields(draft: MediaConnectionDraft): MediaConnection {
  return parseMediaConnection({ ...draft, id: '00000000-0000-4000-8000-000000000000' });
}

// Files read and sent a few at a time, so any number of them can be uploaded without holding them all in memory.
const UPLOAD_BATCH_FILES = 4;

async function uploadPaths(target: MediaService, folder: string, filePaths: readonly string[]): Promise<MediaListing> {
  assert(filePaths.length > 0, 'An upload names a file');
  // Every path is checked before the first byte is sent, so a folder in the pick refuses the whole of it.
  filePaths.forEach(checkUpload);
  let listing = await target.upload(folder, readUploads(filePaths.slice(0, UPLOAD_BATCH_FILES)));
  for (let at = UPLOAD_BATCH_FILES; at < filePaths.length; at += UPLOAD_BATCH_FILES) {
    listing = await target.upload(folder, readUploads(filePaths.slice(at, at + UPLOAD_BATCH_FILES)));
  }
  return listing;
}

function checkUpload(file: string): void {
  const stat = fs.statSync(file);
  if (!stat.isFile()) {
    throw new Error(`${path.basename(file)} is a folder; upload the files in it.`);
  }
  if (stat.size > MEDIA_HTTP_LIMITS.fileBytesMax) {
    throw new Error(`${path.basename(file)} is larger than ${Math.floor(MEDIA_HTTP_LIMITS.fileBytesMax / 1024 / 1024)} MB.`);
  }
}

function readUploads(filePaths: readonly string[]): readonly UploadFile[] {
  return filePaths.map((file) => {
    checkUpload(file);
    return { name: path.basename(file), bytes: fs.readFileSync(file) };
  });
}

// Expected failures — offline, a revoked key, a missing bucket, a name taken —
// are answers, not crashes: the panel shows them where the person is looking.
async function attempt<T>(run: () => Promise<T>): Promise<MediaResult<T>> {
  try {
    return { ok: true, value: await run() };
  } catch (error: unknown) {
    return failureOf(error);
  }
}

function attemptSync<T>(run: () => T): MediaResult<T> {
  try {
    return { ok: true, value: run() };
  } catch (error: unknown) {
    return failureOf(error);
  }
}

// A described failure keeps its reference so the panel can say it in the language on screen.
function failureOf(error: unknown): { readonly ok: false; readonly message: string; readonly messageRef?: MessageRef } {
  if (error instanceof DescribedError && error.problem.messageRef !== undefined) {
    return { ok: false, message: error.problem.message.slice(0, failureMessageCharsMax), messageRef: error.problem.messageRef };
  }
  return { ok: false, message: messageOf(error) };
}

function messageOf(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  return message.slice(0, failureMessageCharsMax) || translateMain('error.media.hostSilent');
}
