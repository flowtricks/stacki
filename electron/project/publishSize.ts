import { ensureToolPath } from '../lib/nodeTools';
import path from 'node:path';
import { err, ok, type Result } from '../../shared/core/result';
import { readPublishRecords } from './publishRecords';
import { described } from '../../shared/properties/i18n/messageRef';

export type PublishPurpose = 'github' | 'hosting';

// A site of any size publishes (AGENTS.md rule 11): nothing here counts files or bytes. What the capture must prove is
// that every entry is a file inside the site, so a submodule or an escaping path is refused before checkout.
export async function checkPublishTree(root: string, tree: string): Promise<Result<void>> {
  ensureToolPath();
  return readPublishRecords(root, ['ls-tree', '-r', '-l', '-z', tree], process.env, (record) => {
    const entry = parsePublishTreeEntry(record);
    return Promise.resolve(entry.ok ? ok(undefined) : entry);
  });
}

export function parsePublishTreeEntry(record: string): Result<number> {
  const match = /^(?:100644|100755|120000) blob (?:[a-f0-9]{40}|[a-f0-9]{64}) +([0-9]+)\t([\s\S]+)$/.exec(record);
  if (match?.[1] === undefined || match[2] === undefined) {
    return err({ code: 'git-output', ...described('publish.git.error.badTreeEntry') });
  }
  const file = parsePublishPath(match[2]);
  if (!file.ok) {
    return file;
  }
  const size = Number(match[1]);
  if (!Number.isSafeInteger(size) || size < 0) {
    return err({ code: 'git-output', ...described('publish.git.error.invalidSize') });
  }
  return ok(size);
}

function parsePublishPath(file: string): Result<string> {
  if (path.isAbsolute(file) || file.split('/').some((part) => part === '..' || part === '')) {
    return err({ code: 'git-output', ...described('publish.git.error.pathOutside') });
  }
  return ok(file);
}
