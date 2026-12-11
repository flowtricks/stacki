// The picture of an image the dev server sampled. Astro hands an imported image
// to a page as `{ src, width, height, format }`, its `src` an address on the dev
// server: `/@fs/Users/…/src/assets/hero.webp?origWidth=…` for a file Vite serves
// by its absolute path, or `/src/assets/hero.webp` for one under the project's
// root. The picker draws pictures the way an import's row does (importedImage.tsx):
// from the project file, through the main process's thumbnails, so a picture never
// depends on the dev server being up or on its origin. This turns an address into
// the module specifier that reaches the same file from the file being edited.
//
// Pure, so the rules are pinned by tests without a renderer.

import { assert } from '../../../shared/core/assert';
import { LIMITS, PLATFORM_LIMITS } from '../../../shared/core/limits';

/** The prefix Vite serves a file outside its root by, followed by the file's absolute path. */
const FS_PREFIX = '/@fs/';
// Path steps a relative specifier climbs at most: a project is never deeper than this.
const PATH_STEPS_MAX = PLATFORM_LIMITS.arrayLengthMax;

/**
 * The specifier (`../assets/hero.webp`) that names the file at `address` from the file `fromFile`, both in project
 * `projectPath`; undefined when the address is not a file of this project (a web address, another project's file).
 * `fromFile` is absolute, or relative to the project.
 */
export function imageAddressSpec(
  address: string,
  site: { readonly projectPath: string | undefined; readonly fromFile: string | undefined },
): string | undefined {
  assert(address.length <= LIMITS.attrCharsMax, 'imageAddressSpec: an address is bounded');
  const { projectPath, fromFile } = site;
  if (projectPath === undefined || fromFile === undefined) {
    return undefined;
  }
  const target = projectFileOf(address, projectPath);
  if (target === undefined) {
    return undefined;
  }
  const from = fromFile.startsWith('/') ? fromFile : `${projectPath}/${fromFile}`;
  const spec = relativeSpec(directoryOf(from), target);
  assert(spec.startsWith('.'), 'imageAddressSpec: a relative specifier');
  return spec;
}

// The absolute path of the project file an address names, or undefined when it names none.
function projectFileOf(address: string, projectPath: string): string | undefined {
  const bare = decoded((address.split(/[?#]/)[0] ?? '').trim());
  if (bare.startsWith(FS_PREFIX)) {
    const absolute = `/${bare.slice(FS_PREFIX.length).replace(/^\/+/, '')}`;
    return absolute.startsWith(`${projectPath}/`) ? absolute : undefined;
  }
  // Under Vite's root, an address is the file's path in the project: `/src/assets/hero.webp`.
  if (bare.startsWith('/src/')) {
    return `${projectPath}${bare}`;
  }
  return undefined;
}

function decoded(text: string): string {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}

function directoryOf(file: string): string {
  return file.slice(0, Math.max(file.lastIndexOf('/'), 0));
}

// `../assets/hero.webp`: from the directory `from` to the file `to`, both absolute.
function relativeSpec(from: string, to: string): string {
  const fromSteps = from.split('/').filter((step) => step !== '');
  const toSteps = to.split('/').filter((step) => step !== '');
  assert(fromSteps.length <= PATH_STEPS_MAX, 'relativeSpec: the path is bounded');
  let shared = 0;
  while (shared < fromSteps.length && shared < toSteps.length - 1 && fromSteps[shared] === toSteps[shared]) {
    shared++;
  }
  const up = fromSteps.length - shared;
  const down = toSteps.slice(shared).join('/');
  return up === 0 ? `./${down}` : `${'../'.repeat(up)}${down}`;
}
