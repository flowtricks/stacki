// The plain file port of the font service: project files on disk, every path checked to stay inside the
// project and pass through no link (seoFiles.ts). Desktop's handlers write text through the document actors
// instead (electron/handlers/fontHandlers.ts); this port serves tests and any host without actors.
import * as fs from 'node:fs';
import * as path from 'node:path';
import { err, ok } from '../../../shared/core/result';
import { projectPath, readWholeProjectFile, writeProjectFile } from '../seo/seoFiles';
import { UnreadableFileError } from '../seo/seoStore';
import { bytesDigest } from './fontStaging';
import type { FontFilePort } from './fontStore';

/** Reads a project text, refusing one that cannot be edited safely. */
export function readProjectText(root: string, file: string): string | undefined {
  const read = readWholeProjectFile(root, file);
  if (read.kind === 'unreadable') {
    throw new UnreadableFileError(file);
  }
  return read.kind === 'text' ? read.text : undefined;
}

export function projectExists(root: string, file: string): boolean {
  const absolute = projectPath(root, file);
  return absolute === undefined || fs.existsSync(absolute);
}

/** Makes a binary file only where there is none, in a folder made inside the project. */
export function createProjectFile(
  root: string,
  file: string,
  bytes: Uint8Array,
  write: (absolute: string, bytes: Uint8Array) => boolean,
): ReturnType<FontFilePort['createFile']> {
  const absolute = projectPath(root, file);
  if (absolute === undefined) {
    return err('filesystem');
  }
  if (fs.existsSync(absolute)) {
    return err('exists');
  }
  try {
    fs.mkdirSync(path.dirname(absolute), { recursive: true });
  } catch {
    return err('filesystem');
  }
  // The folder may have been made through a link since the path was checked.
  if (projectPath(root, file) === undefined) {
    return err('filesystem');
  }
  return write(absolute, bytes) ? ok(undefined) : err('exists');
}

export function removeProjectFile(root: string, file: string, digest: ReturnType<typeof bytesDigest>): ReturnType<FontFilePort['removeFile']> {
  const absolute = projectPath(root, file);
  if (absolute === undefined) {
    return err('filesystem');
  }
  try {
    if (bytesDigest(fs.readFileSync(absolute)) !== digest) {
      return err('changed');
    }
    fs.rmSync(absolute);
    return ok(undefined);
  } catch {
    return err('filesystem');
  }
}

/** Writes a new file's bytes only where nothing is (`wx`), so a font file is never written over. */
export function writeExclusive(absolute: string, bytes: Uint8Array): boolean {
  try {
    fs.writeFileSync(absolute, bytes, { flag: 'wx' });
    return true;
  } catch {
    return false;
  }
}

export function plainFontPort(root: string): FontFilePort {
  return {
    readText: (file) => readProjectText(root, file),
    writeText: (file, before, after) => {
      if (readProjectText(root, file) !== before) {
        return err('changed');
      }
      writeProjectFile(root, file, after);
      return ok(undefined);
    },
    createFile: (file, bytes) => createProjectFile(root, file, bytes, writeExclusive),
    removeFile: (file, digest) => removeProjectFile(root, file, digest),
  };
}
