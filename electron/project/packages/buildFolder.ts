// Where a test build writes: a fresh folder inside the project's own node_modules, removed however the build ends.
//
// Why there and not in the computer's temporary folder: a server-rendered site's build writes a server bundle and then
// runs it to make the prerendered pages, and that bundle imports packages by name (`react`, `nodemailer`). Node looks
// for them in the node_modules folders above the bundle, so from the temporary folder none is found and a site that
// builds normally "did not build" (measured on Astro 5, 6 and 7 with the Node and Vercel adapters, under npm, pnpm and
// Bun). Inside node_modules the packages are found as they are from the site's own `dist`; the folder is on the
// project's own drive (on Windows the temporary folder may not be); and git and the file watchers already skip it.
//
// Adapters also write folders of their own at the project's top, whatever the output folder is (Vercel empties
// `.vercel/output`; Cloudflare's `.wrangler/deploy` names the output folder, which is about to be removed). Those are
// moved aside for the build and put back after it, so a deploy that follows uses the site's own build.
//
// A build stopped by a crash leaves its folder behind. The next read of the project's packages, or the next build, clears
// it and puts back what had been moved aside; the folder itself is the only record needed.
import * as fs from 'node:fs';
import * as path from 'node:path';
import { assert } from '../../../shared/core/assert';
import { toRecord } from '../../../shared/core/record';
import { PACKAGES_LIMITS } from '../../../shared/properties/packages/packagesLimits';
import { readJson } from '../../lib/mainHelpers';

/** Holds the project's test builds, one folder each, inside its node_modules. */
export const TEST_BUILDS_FOLDER = '.stacki-build';

/** What adapters write at the project's top, by the folder they own. State kept beside them (`.netlify/state.json`) stays. */
const ADAPTER_OUTPUTS = [
  ['.cloudflare', 'output'],
  ['.netlify', 'build'],
  ['.netlify', 'v1'],
  ['.netlify', 'v2'],
  ['.vercel', 'output'],
  ['.wrangler', 'deploy'],
] as const;

// In a build's own folder: what was moved aside, and a mark for each output that was not there before.
const KEPT = 'kept';
const ABSENT = 'absent';
// Windows reports a folder busy for a moment while an ended process's handles close.
const REMOVE = { recursive: true, force: true, maxRetries: 10, retryDelay: 100 } as const;

export interface TestBuildFolder {
  /** The empty folder the build writes into. */
  readonly out: string;
  /** Removes everything the build made and puts back what was moved aside. */
  readonly remove: () => void;
}

// Files in node_modules take no `type` from the project's package.json (Node stops looking there), so a server bundle
// made of `.js` files would be read as CommonJS. The build's folder repeats the project's own.
function moduleType(root: string): 'module' | 'commonjs' {
  try {
    return toRecord(readJson(path.join(root, 'package.json')))?.['type'] === 'module' ? 'module' : 'commonjs';
  } catch {
    return 'commonjs'; // No readable package.json: Node's own answer.
  }
}

/** Opens a fresh folder for one test build of the site at `root`. */
export function openTestBuildFolder(root: string): TestBuildFolder {
  clearTestBuilds(root);
  const builds = buildsFolder(root);
  // In a workspace the packages may all be in a folder above, and this makes the project's own node_modules: Node finds
  // them from there too, and it goes again with the build.
  fs.mkdirSync(builds, { recursive: true });
  // For a project whose node_modules git does not ignore: this folder, and this file, are ignored on their own.
  fs.writeFileSync(path.join(builds, '.gitignore'), '*\n');
  // The process is in the name, so a second Stacki never clears a build that is still running.
  const folder = fs.mkdtempSync(path.join(builds, `${String(process.pid)}-`));
  fs.writeFileSync(path.join(folder, 'package.json'), `${JSON.stringify({ private: true, type: moduleType(root) })}\n`);
  const out = path.join(folder, 'out');
  fs.mkdirSync(out);
  setAside(root, folder);
  return { out, remove: () => removeBuild(root, builds, folder) };
}

function buildsFolder(root: string): string {
  assert(path.isAbsolute(root), 'A test build folder starts from an absolute project folder');
  return path.join(root, 'node_modules', TEST_BUILDS_FOLDER);
}

/** Clears what test builds that never ended left behind, and puts back what they had moved aside. Not while one runs here. */
export function clearTestBuilds(root: string): void {
  const builds = buildsFolder(root);
  const left = fs.existsSync(builds) ? fs.readdirSync(builds, { withFileTypes: true }) : [];
  for (const entry of left) {
    if (entry.isDirectory() && !runsElsewhere(entry.name)) {
      removeBuild(root, builds, path.join(builds, entry.name));
    }
  }
}

// Whether the build in the folder `name` belongs to another process that is still running. This process's own are never
// running here: the app runs one package change at a time (packageJobs.ts).
function runsElsewhere(name: string): boolean {
  const processId = Number.parseInt(name, 10);
  if (!Number.isSafeInteger(processId) || processId <= 0 || processId === process.pid) {
    return false;
  }
  try {
    process.kill(processId, 0);
    return true;
  } catch (error: unknown) {
    return toRecord(error)?.['code'] === 'EPERM'; // It runs, as someone else.
  }
}

function setAside(root: string, folder: string): void {
  for (const [owner, output] of ADAPTER_OUTPUTS) {
    const at = path.join(root, owner, output);
    const mark = fs.existsSync(at) ? KEPT : ABSENT;
    fs.mkdirSync(path.join(folder, mark, owner), { recursive: true });
    const held = path.join(folder, mark, owner, output);
    if (mark === ABSENT) {
      fs.mkdirSync(held);
      continue;
    }
    try {
      fs.renameSync(at, held);
    } catch (failure: unknown) {
      // In use by another program, or on another drive: the build then writes over it, as the site's own build does.
      console.warn(`A test build could not move ${owner}/${output} aside.`, String(failure));
    }
  }
}

function putBack(root: string, folder: string): void {
  // A person may have built the site themselves since a crash; what is newer than any build of ours stays.
  const newestOfOursMs = fs.statSync(path.join(folder, 'package.json'), { throwIfNoEntry: false })?.mtimeMs ?? 0;
  for (const [owner, output] of ADAPTER_OUTPUTS) {
    const at = path.join(root, owner, output);
    const kept = path.join(folder, KEPT, owner, output);
    const wasKept = fs.existsSync(kept);
    if (!wasKept && !fs.existsSync(path.join(folder, ABSENT, owner, output))) {
      continue; // It could not be moved aside, so what is there now is not ours to remove.
    }
    const made = fs.statSync(at, { throwIfNoEntry: false });
    if (made !== undefined && made.birthtimeMs > newestOfOursMs + PACKAGES_LIMITS.buildMsMax) {
      continue;
    }
    fs.rmSync(at, REMOVE);
    if (wasKept) {
      fs.mkdirSync(path.join(root, owner), { recursive: true });
      fs.renameSync(kept, at);
    } else {
      removeWhenEmpty(path.join(root, owner));
    }
  }
}

function removeWhenEmpty(folder: string): void {
  try {
    fs.rmdirSync(folder);
  } catch {
    // It holds something else, or was never made.
  }
}

function removeBuild(root: string, builds: string, folder: string): void {
  try {
    putBack(root, folder);
    fs.rmSync(folder, REMOVE);
    if (fs.readdirSync(builds).every((name) => name === '.gitignore')) {
      fs.rmSync(builds, REMOVE);
      removeWhenEmpty(path.dirname(builds));
    }
  } catch (failure: unknown) {
    // Something still holds a file. The build's answer stands, and the next test build clears what is left.
    console.warn('A test build folder could not be removed.', String(failure));
  }
}
