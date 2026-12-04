// Desktop's way for the settings services (Config, Redirects, Packages, the setting trace) to write project text:
// through the document actors, the one writer of project text (a change, or a new `_redirects`), and removal of a
// file only while it holds what the step wrote (undoing a new `_redirects`).
import * as fs from 'node:fs';
import * as path from 'node:path';
import { err, ok } from '../../shared/core/result';
import { digestOf } from '../documents/atomicWrite';
import type { DocumentActors } from '../documents/documentActors';
import { readEditableText, removeProjectText, type TextReads } from '../project/changeSteps/textFiles';
import type { TextFilePort } from '../project/changeSteps/textSteps';
import { projectPath } from '../project/seo/seoFiles';
import type { MainHost } from './mainHost';

export type TextPortHost = Pick<MainHost, 'noteAppWrite'> & { readonly documents: Pick<DocumentActors, 'writeText' | 'create'> };

export function desktopTextPort(root: string, host: TextPortHost, options: TextReads = { reads: 'bounded' }): TextFilePort {
  const absoluteOf = (file: string): string | undefined => projectPath(root, file);
  return {
    readText: (file) => readEditableText(root, file, options),
    writeText: (file, before, after) => {
      const absolute = absoluteOf(file);
      if (absolute === undefined) {
        return err('filesystem');
      }
      const report = host.documents.writeText(absolute, after, digestOf(before));
      if (report.tag !== 'applied') {
        return err(report.tag === 'rejected' && report.reason === 'write-failed' ? 'filesystem' : 'changed');
      }
      host.noteAppWrite(absolute);
      return ok(undefined);
    },
    createText: (file, text) => {
      const absolute = absoluteOf(file);
      if (absolute === undefined) {
        return err('filesystem');
      }
      try {
        fs.mkdirSync(path.dirname(absolute), { recursive: true });
      } catch {
        return err('filesystem');
      }
      // The folder may have been made through a link since the path was checked.
      if (absoluteOf(file) === undefined) {
        return err('filesystem');
      }
      const created = host.documents.create(absolute, text);
      if (!created.ok) {
        return err(created.error.code === 'exists' ? 'exists' : 'filesystem');
      }
      host.noteAppWrite(absolute);
      return ok(undefined);
    },
    removeText: (file, text) => {
      const removed = removeProjectText(root, file, text);
      if (removed.ok) {
        host.noteAppWrite(path.join(root, ...file.split('/')));
      }
      return removed;
    },
  };
}
