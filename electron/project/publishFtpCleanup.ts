// Which files Stacki put on an FTP server, and removing the ones the site no longer has. The list lives on the server,
// beside the site, so every computer that publishes sees the same one. Only a file on that list is ever deleted:
// what Stacki did not upload (a cPanel folder, mail, another app) is never touched, even when the server folder is
// the account's home. The list is written on every publish, so turning cleanup on later still knows the older files.
import { readdir, stat } from 'node:fs/promises';
import path from 'node:path';
import { Readable, Writable } from 'node:stream';
import { FTPError, type Client } from 'basic-ftp';
import { list, record } from '../../shared/core/boundary';

export const FTP_FILE_LIST = '.stacki-published.json';
const PERMANENT = 500;
const NOT_FOUND = 550;
// Syntax error, not implemented, not implemented for that parameter: the server has no SIZE.
const NOT_IMPLEMENTED: ReadonlySet<number> = new Set([500, 502, 504]);

/** The build's files as the server paths they get, relative to the server folder. */
export async function buildFiles(folder: string): Promise<readonly string[]> {
  const files: string[] = [];
  for (const name of await readdir(folder, { recursive: true })) {
    if ((await stat(path.join(folder, name))).isFile()) {
      files.push(name.split(path.sep).join('/'));
    }
  }
  return files.filter((name) => name !== FTP_FILE_LIST);
}

/** The list is the server's data: only plain relative paths are accepted, so it can never point outside the folder. */
export function parseFileList(source: string): readonly string[] {
  try {
    const input: unknown = JSON.parse(source);
    return list((entry) => entry)(record(input)['files']).filter(isSitePath);
  } catch {
    return [];
  }
}

function isSitePath(entry: unknown): entry is string {
  if (typeof entry !== 'string' || entry === FTP_FILE_LIST || /[\\\p{Cc}]/u.test(entry)) {
    return false;
  }
  return entry.split('/').every((part) => part !== '' && part !== '.' && part !== '..');
}

/** What an earlier publish uploaded and this build no longer has. */
export function staleFiles(previous: readonly string[], current: readonly string[]): readonly string[] {
  // An empty build is a broken build, not a request to delete the whole site.
  if (current.length === 0) {
    return [];
  }
  // Compared without case: on a server that ignores it, deleting `About.html` would delete the new `about.html`.
  const kept = new Set(current.map((name) => name.toLowerCase()));
  return previous.filter((name) => !kept.has(name.toLowerCase()));
}

export async function readFileList(client: Client): Promise<readonly string[]> {
  const parts: Buffer[] = [];
  const target = new Writable({
    write(chunk: Buffer, _encoding, done) {
      parts.push(chunk);
      done();
    },
  });
  // Asked first on the control connection. A refused download makes some servers drop the data connection they
  // opened, and basic-ftp then closes the whole session, so a first publish would fail at random.
  try {
    await client.size(FTP_FILE_LIST);
  } catch (failure: unknown) {
    if (!(failure instanceof FTPError) || failure.code < PERMANENT) {
      throw failure;
    }
    // No list yet: nothing is known to be Stacki's, so nothing is deleted. A server without SIZE is asked by download.
    if (!NOT_IMPLEMENTED.has(failure.code)) {
      return [];
    }
  }
  try {
    await client.downloadTo(target, FTP_FILE_LIST);
  } catch (failure: unknown) {
    // Servers answer 550 or 551 for a missing file, so any permanent refusal counts; a temporary one (4xx) still fails.
    if (failure instanceof FTPError && failure.code >= PERMANENT) {
      return [];
    }
    throw failure;
  }
  return parseFileList(Buffer.concat(parts).toString('utf8'));
}

export async function writeFileList(client: Client, files: readonly string[]): Promise<void> {
  await client.uploadFrom(Readable.from([Buffer.from(JSON.stringify({ version: 1, files }))]), FTP_FILE_LIST);
}

/** Deletes `stale`, then any folder that left empty. Returns what the server would not delete, to try again next time. */
export async function deleteFiles(client: Client, stale: readonly string[]): Promise<readonly string[]> {
  const left: string[] = [];
  const folders = new Set<string>();
  for (const name of stale) {
    try {
      await client.remove(name);
    } catch (failure: unknown) {
      if (!(failure instanceof FTPError)) {
        throw failure;
      }
      if (failure.code !== NOT_FOUND) {
        left.push(name);
      }
    }
    const parts = name.split('/').slice(0, -1);
    parts.forEach((_part, index) => folders.add(parts.slice(0, index + 1).join('/')));
  }
  // Deepest first. A folder that still holds anything refuses to be removed, which is the check wanted.
  for (const folder of [...folders].sort((left, right) => right.length - left.length)) {
    try {
      await client.removeEmptyDir(folder);
    } catch (failure: unknown) {
      if (!(failure instanceof FTPError)) {
        throw failure;
      }
    }
  }
  return left;
}
