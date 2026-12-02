// The resolver's guard on where it may look. An import specifier comes from a
// file in the project, which is data like any other: `../../etc/passwd` is
// refused before any host is asked to read it, and a path a host answers with
// is checked again before it is believed. Pure string work on `/` paths.

import { assert } from '../../../shared/core/assert';

/** What an import names, as far as following it goes. */
export type SpecifierKind = 'project' | 'package' | 'outside';

// Path segments one specifier is split into before it is refused as absurd.
const SEGMENTS_MAX = 64;
const DATA_FILE = /\.(?:json|jsonc|ya?ml|toml|csv|tsv)$/i;

/** Whether `spec`, imported by the project file `fromFile`, stays in the project, names a package, or escapes. */
export function specifierKind(fromFile: string, spec: string): SpecifierKind {
  assert(isProjectFile(fromFile), 'specifierKind: the importer is a project-relative file');
  if (spec.length === 0 || spec.includes('\0') || spec.includes('\\')) {
    return 'outside';
  }
  if (spec.startsWith('/') || /^[A-Za-z]:/.test(spec) || /^[a-z][\w+.-]*:\/\//i.test(spec)) {
    return 'outside';
  }
  if (spec.startsWith('.')) {
    const joined = joinedPath(directoryOf(fromFile), spec);
    return joined === undefined ? 'outside' : 'project';
  }
  // A project alias (`@/utils/content`, `~/data`) is the host's to resolve; it can only point inside.
  if (spec.startsWith('@/') || spec.startsWith('~/') || spec.startsWith('#')) {
    return spec.split('/').includes('..') ? 'outside' : 'project';
  }
  return 'package';
}

/** Whether a path a host answered with is a plain project-relative file: no `..`, not absolute, `/`-separated. */
export function isProjectFile(file: string): boolean {
  if (file.length === 0 || file.startsWith('/') || file.includes('\\') || file.includes('\0') || /^[A-Za-z]:/.test(file)) {
    return false;
  }
  const segments = file.split('/');
  if (segments.length > SEGMENTS_MAX) {
    return false;
  }
  return segments.every((segment) => segment !== '' && segment !== '.' && segment !== '..');
}

/** Whether a file is data rather than code: what a CMS table or the data editor opens. */
export function isDataFile(pathOrSpec: string): boolean {
  return DATA_FILE.test(pathOrSpec.split('?')[0] ?? '');
}

function directoryOf(file: string): string {
  const slash = file.lastIndexOf('/');
  return slash === -1 ? '' : file.slice(0, slash);
}

// `base` joined with a relative specifier, or undefined when it climbs above the project root.
function joinedPath(base: string, spec: string): string | undefined {
  const out = base === '' ? [] : base.split('/');
  const parts = spec.split('/');
  if (parts.length > SEGMENTS_MAX) {
    return undefined;
  }
  for (const part of parts) {
    if (part === '' || part === '.') {
      continue;
    }
    if (part === '..') {
      if (out.length === 0) {
        return undefined;
      }
      out.pop();
    } else {
      out.push(part);
    }
  }
  const joined = out.join('/');
  assert(!joined.split('/').includes('..'), 'joinedPath: a joined path never climbs');
  return joined;
}
