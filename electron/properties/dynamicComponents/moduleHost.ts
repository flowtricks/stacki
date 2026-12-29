// How the dynamic-component reader reaches a project's files: an import
// specifier resolved the way the editor resolves it everywhere else
// (electron/properties/importPaths.ts), a file read, and an
// `import.meta.glob` pattern listed. Tests pass a host over a fixture; the
// handler passes one over the open project. Every path stays inside the project.

import * as fs from 'fs';
import * as path from 'path';
import { assert } from '../../../shared/core/assert';
import { resolveImportPath } from '../importPaths';
import { readSource } from '../../lib/mainLimits';

export interface ModuleHost {
  /** The absolute file `spec` names from `fromFile`, or undefined when it is not a project file. */
  resolve(fromFile: string, spec: string): string | undefined;
  /** The file's text, or undefined when it cannot be read. */
  read(file: string): string | undefined;
  /** The file's path relative to the project, with forward slashes. */
  relative(file: string): string;
  /** The files a glob pattern matches from `fromFile`, keyed as Vite keys them: the pattern's own prefix, then the path. */
  glob(fromFile: string, pattern: string): readonly { readonly key: string; readonly file: string }[];
}

// Folders a glob never walks into: they are tooling, not the project's own source.
const SKIPPED_FOLDERS: ReadonlySet<string> = new Set(['node_modules', '.git', 'dist', '.astro', '.stacki', '.cloudflare']);

export function projectModuleHost(projectPath: string): ModuleHost {
  const root = path.resolve(projectPath);
  const inside = (file: string): boolean => {
    const relative = path.relative(root, file);
    return relative !== '' && !relative.startsWith('..') && !path.isAbsolute(relative);
  };
  return {
    resolve: (fromFile, spec) => {
      const found = resolveImportPath(root, fromFile, spec);
      return found !== undefined && inside(found) ? found : undefined;
    },
    read: (file) => {
      if (!inside(file)) {
        return undefined;
      }
      try {
        return readSource(file);
      } catch {
        return undefined;
      }
    },
    relative: (file) => path.relative(root, file).split(path.sep).join('/'),
    glob: (fromFile, pattern) => globFiles(root, fromFile, pattern).filter((match) => inside(match.file)),
  };
}

/**
 * The files `pattern` matches: `./` and `../` from the importing file's folder,
 * `/` from the project root. `*` is one path segment's characters, `**` any
 * folders, `{a,b}` either. The walk visits each folder under the pattern's
 * fixed prefix once: bounded by the folders that exist, never by a count.
 */
export function globFiles(root: string, fromFile: string, pattern: string): readonly { readonly key: string; readonly file: string }[] {
  if (pattern.startsWith('!')) {
    return [];
  }
  const fixedEnd = fixedPrefixEnd(pattern);
  const fixed = pattern.slice(0, fixedEnd);
  let base: string;
  if (fixed.startsWith('./') || fixed.startsWith('../')) {
    base = path.resolve(path.dirname(fromFile), fixed);
  } else if (fixed.startsWith('/')) {
    base = path.join(root, fixed);
  } else {
    return [];
  }
  const matcher = globExpression(pattern.slice(fixedEnd));
  const found: { key: string; file: string }[] = [];
  const folders: string[] = [base];
  for (let index = 0; index < folders.length; index += 1) {
    const folder = folders[index];
    assert(folder !== undefined, 'globFiles: a queued folder exists');
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(folder, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      const file = path.join(folder, entry.name);
      if (entry.isDirectory()) {
        if (!SKIPPED_FOLDERS.has(entry.name)) {
          folders.push(file);
        }
      } else if (entry.isFile()) {
        const rest = path.relative(base, file).split(path.sep).join('/');
        if (matcher.test(rest)) {
          found.push({ key: fixed + rest, file });
        }
      }
    }
  }
  return found.sort((left, right) => (left.key < right.key ? -1 : left.key > right.key ? 1 : 0));
}

// Where the pattern's fixed folders end: after the last `/` before the first wildcard.
function fixedPrefixEnd(pattern: string): number {
  const wild = pattern.search(/[*?{[]/);
  const upTo = wild === -1 ? pattern.length : wild;
  return pattern.lastIndexOf('/', upTo) + 1;
}

function globExpression(rest: string): RegExp {
  let source = '';
  for (let index = 0; index < rest.length; index += 1) {
    const character = rest.charAt(index);
    if (rest.startsWith('**/', index)) {
      source += '(?:.*/)?';
      index += 2;
    } else if (rest.startsWith('**', index)) {
      source += '.*';
      index += 1;
    } else if (character === '*') {
      source += '[^/]*';
    } else if (character === '?') {
      source += '[^/]';
    } else if (character === '{') {
      const close = rest.indexOf('}', index);
      if (close === -1) {
        source += '\\{';
      } else {
        const options = rest
          .slice(index + 1, close)
          .split(',')
          .map((option) => option.replace(/[.+^$()|[\]\\]/g, '\\$&').replace(/\*/g, '[^/]*'));
        source += `(?:${options.join('|')})`;
        index = close;
      }
    } else {
      source += character.replace(/[.+^$()|[\]\\{}]/g, '\\$&');
    }
  }
  return new RegExp(`^${source}$`);
}
