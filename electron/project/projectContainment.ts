// Whether a path is inside the project the app has open, when the project was opened through a symbolic link.
//
// The app records the project as the person opened it (`/var/folders/…/my-site`, or a folder they linked), while
// most handlers resolve links first (`fs.realpathSync`, giving `/private/var/folders/…/my-site`). Compared as text,
// every resolved path then looked outside the project: Fonts could not read, and writes were refused with "Refusing
// to touch a file outside the open project". The project is therefore held as both spellings: the one it was opened
// by (kept for what the person sees and for reopening) and its real path, resolved once when it opens. A path is
// inside when it is inside the opened spelling as written (the rule before), or when its own real path, links
// resolved, is inside the real root. A link inside the project that points out of it stays outside by the second
// rule, and a path outside both stays refused, so the guard is no looser than before.

import * as path from 'path';
import { assert } from '../../shared/core/assert';
import { isPathDescendant } from '../lib/platform';

/** The open project's root, as opened and as it really is on disk. */
export interface ProjectRoots {
  readonly opened: string;
  readonly real: string;
}

/** What this needs of the file system: a link resolver that throws for a path that does not exist. */
export interface ContainmentSystem {
  readonly realpath: (target: string) => string;
}

/** The project's two roots, its real path resolved once. A project that cannot be resolved keeps its own spelling. */
export function projectRootsOf(projectPath: string, system: ContainmentSystem): ProjectRoots {
  const opened = path.resolve(projectPath);
  let real = opened;
  try {
    real = path.resolve(system.realpath(opened));
  } catch {
    // A folder that is gone (or not yet readable) has no other spelling; the opened one still guards it.
  }
  assert(path.isAbsolute(opened), 'projectRootsOf: the opened root is absolute');
  assert(path.isAbsolute(real), 'projectRootsOf: the real root is absolute');
  return { opened, real };
}

/** Inside the project by either rule (see the top of this file); the project root itself is not inside. */
export function isInsideProject(roots: ProjectRoots, filePath: string, system: ContainmentSystem): boolean {
  const absolute = path.resolve(filePath);
  if (isPathDescendant(roots.opened, absolute)) {
    return true;
  }
  const real = realPathOf(absolute, system);
  return real !== undefined && isPathDescendant(roots.real, real);
}

/**
 * A path's real location: the real path of its nearest existing folder, with the parts that do not exist yet (a file
 * about to be written) joined back on. Undefined when not even the file system's root resolves. The walk climbs one
 * folder a step, so it is bounded by the path's depth.
 */
export function realPathOf(absolute: string, system: ContainmentSystem): string | undefined {
  assert(path.isAbsolute(absolute), 'realPathOf: the path is absolute');
  const depthMax = absolute.split(path.sep).length + 1;
  const missing: string[] = [];
  let current = absolute;
  for (let step = 0; step < depthMax; step++) {
    try {
      return path.join(system.realpath(current), ...missing.slice().reverse());
    } catch {
      const parent = path.dirname(current);
      if (parent === current) {
        return undefined;
      }
      missing.push(path.basename(current));
      current = parent;
    }
  }
  assert(false, 'realPathOf: the walk reaches the root within the path depth');
}
