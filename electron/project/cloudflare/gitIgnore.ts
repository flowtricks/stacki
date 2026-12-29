// @astrojs/cloudflare 15 writes its build and its local data into `.cloudflare/`, where 14 used folders sites already keep
// out of Git. Publishing records everything Git does not ignore, so a site that moves to 15 has to ignore this folder too,
// as Cloudflare's own `cf migrate` makes it.
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

const FILE = '.gitignore';
const FOLDER = '.cloudflare/';

interface IgnoreChange {
  readonly file: string;
  readonly before: string | undefined;
  readonly after: string;
}

/** The line to add; undefined when the folder is ignored by name already, or the site is not kept in Git. */
export function ignoreCloudflareFolder(root: string): IgnoreChange | undefined {
  const file = path.join(root, FILE);
  if (!existsSync(file)) {
    return existsSync(path.join(root, '.git')) ? { file: FILE, before: undefined, after: `${FOLDER}\n` } : undefined;
  }
  const before = readFileSync(file, 'utf8');
  if (/^\/?\.cloudflare\/?\s*$/m.test(before)) {
    return undefined;
  }
  const eol = before.includes('\r\n') ? '\r\n' : '\n';
  const separator = before === '' || before.endsWith('\n') ? '' : eol;
  return { file: FILE, before, after: `${before}${separator}${FOLDER}${eol}` };
}
