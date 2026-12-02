// The plain text-file port (textSteps.ts): project files on disk, every path checked to stay inside the project
// and pass through no link (seo/seoFiles.ts). Desktop's handlers write through the document actors instead;
// this port serves tests, and the removal half (which the actors have no verb for) serves Desktop too.
import * as fs from 'node:fs';
import { err, ok, type Result } from '../../../shared/core/result';
import { projectPath, readProjectFile, textDigest, writeProjectFile } from '../seo/seoFiles';
import { UnreadableFileError } from '../seo/seoStore';
import type { PortFailure, TextFilePort } from './textSteps';

/** Reads a project text, refusing one that cannot be edited safely. */
export function readEditableText(root: string, file: string): string | undefined {
  const read = readProjectFile(root, file);
  if (read.kind === 'unreadable') {
    throw new UnreadableFileError(file);
  }
  return read.kind === 'text' ? read.text : undefined;
}

/** Removes a text file only while it holds exactly `text`. */
export function removeProjectText(root: string, file: string, text: string): Result<void, PortFailure> {
  const absolute = projectPath(root, file);
  if (absolute === undefined) {
    return err('filesystem');
  }
  try {
    if (textDigest(fs.readFileSync(absolute, 'utf8')) !== textDigest(text)) {
      return err('changed');
    }
    fs.rmSync(absolute);
    return ok(undefined);
  } catch {
    return err('filesystem');
  }
}

export function plainTextPort(root: string): TextFilePort {
  return {
    readText: (file) => readEditableText(root, file),
    writeText: (file, before, after) => {
      if (readEditableText(root, file) !== before) {
        return err('changed');
      }
      writeProjectFile(root, file, after);
      return ok(undefined);
    },
    createText: (file, text) => {
      if (readEditableText(root, file) !== undefined) {
        return err('exists');
      }
      writeProjectFile(root, file, text);
      return ok(undefined);
    },
    removeText: (file, text) => removeProjectText(root, file, text),
  };
}
