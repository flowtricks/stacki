// "Build to see the result": the project's own `astro build`, run on a copy of its files in a temporary folder
// outside the project, so the person's `dist/` (and any folder an adapter writes, like `.vercel/`) is never
// touched. Only the build runs: no install, no package script, no hook. The copy leaves out node_modules
// (linked instead), git and every output folder; it is bounded in files and bytes. The build is bounded in time
// and can be cancelled, and the temporary folder is removed however it ends.
//
// The output is written inside the copy, never beside it: a server-rendered site's build runs the bundle it has just
// written to make the prerendered pages, and Node finds the packages that bundle imports in the node_modules folders
// above it. For the same reason a site of a workspace is copied at its own depth, with the workspace around it linked:
// its packages may be installed in the workspace's folder, and its config may reach there (`../../tsconfig.base.json`).
import type { ChildProcess } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { assert } from '../../../shared/core/assert';
import { err, ok, type Result } from '../../../shared/core/result';
import type { GeneratedProblem } from '../../../shared/properties/seo/seoGenerated';
import { SEO_LIMITS } from '../../../shared/properties/seo/seoLimits';
import { installFolders } from '../../lib/installFolders';
import { stopProcessTree } from '../../lib/nodeTools';
import { builtDirectory } from '../cloudflare/siteVersion';

export const SEO_BUILD_PREFIX = 'stacki-seo-build-';

/** Folders of a project that are never copied: installed packages, history and what builds and tools write. */
const NOT_COPIED: ReadonlySet<string> = new Set([
  'node_modules',
  '.git',
  '.astro',
  '.vercel',
  '.netlify',
  '.output',
  '.wrangler',
  '.cloudflare',
  '.cache',
  '.stacki',
]);

export interface SeoBuildSeams {
  readonly temporaryRoot: () => string;
  /** Starts the build of `site` into `out`; undefined when the project has no Astro to build with. */
  readonly start: (site: string, out: string, project: string) => ChildProcess | undefined;
  readonly timeoutMs: number;
}

export interface BuildFolder {
  /** The temporary build's output folder; valid until `done` is called. */
  readonly out: string;
  readonly done: () => Promise<void>;
}

// Copies the project's own files, bounded; true when everything fit.
function copyProject(source: string, target: string, outputDirectory: string): boolean {
  let files = 0;
  let bytes = 0;
  const skipped = new Set([...NOT_COPIED, outputDirectory.split('/')[0] ?? 'dist']);
  let fits = true;
  fs.cpSync(source, target, {
    recursive: true,
    // Links are copied as links: the build follows them exactly as it would in the project.
    verbatimSymlinks: true,
    errorOnExist: false,
    force: true,
    filter: (from) => {
      if (!fits) {
        return false;
      }
      const relative = path.relative(source, from);
      const top = relative.split(path.sep)[0] ?? '';
      if (relative !== '' && skipped.has(top)) {
        return false;
      }
      const status = fs.lstatSync(from);
      if (status.isFile()) {
        files += 1;
        bytes += status.size;
        if (files > SEO_LIMITS.buildCopyFilesMax || bytes > SEO_LIMITS.buildCopyBytesMax) {
          fits = false;
          return false;
        }
      }
      return true;
    },
  });
  return fits;
}

/** Where the copy's build writes, inside the copy; no project has a folder of this name. */
const OUTPUT_FOLDER = '.stacki-seo-output';

function linkFolder(from: string, to: string): void {
  fs.mkdirSync(path.dirname(to), { recursive: true });
  // A junction needs no permission on Windows and is a plain link elsewhere. Removing the copy removes only the link.
  fs.symlinkSync(from, to, 'junction');
}

// Lays the folders around the project out around its copy, and says where the copy goes: `workspace` itself for a
// project of its own. The other folders of a workspace are linked, and the files beside them copied.
function placeWorkspace(root: string, workspace: string): string {
  const folders = installFolders(root);
  const top = folders.at(-1) ?? root;
  const site = path.join(workspace, path.relative(top, root));
  for (const [index, folder] of folders.entries()) {
    const around = path.join(workspace, path.relative(top, folder));
    fs.mkdirSync(around, { recursive: true });
    const modules = path.join(folder, 'node_modules');
    if (fs.existsSync(modules)) {
      linkFolder(modules, path.join(around, 'node_modules'));
    }
    const inner = folders[index - 1];
    if (inner === undefined) {
      continue; // The project itself, which is copied.
    }
    const towardsProject = path.relative(folder, inner).split(path.sep)[0];
    for (const entry of fs.readdirSync(folder, { withFileTypes: true })) {
      if (entry.name === towardsProject || NOT_COPIED.has(entry.name)) {
        continue;
      }
      if (entry.isDirectory()) {
        linkFolder(path.join(folder, entry.name), path.join(around, entry.name));
      } else if (entry.isFile()) {
        fs.copyFileSync(path.join(folder, entry.name), path.join(around, entry.name));
      }
    }
  }
  return site;
}

function exited(child: ChildProcess, timeoutMs: number, signal: AbortSignal): Promise<'ok' | GeneratedProblem> {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (outcome: 'ok' | GeneratedProblem): void => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        signal.removeEventListener('abort', cancel);
        resolve(outcome);
      }
    };
    const timer = setTimeout(() => {
      stopProcessTree(child);
      finish('build-slow');
    }, timeoutMs);
    const cancel = (): void => {
      stopProcessTree(child);
      finish('cancelled');
    };
    signal.addEventListener('abort', cancel);
    child.on('error', () => finish('build-failed'));
    child.on('exit', (code) => finish(code === 0 ? 'ok' : 'build-failed'));
  });
}

/** Keeps the last few thousand characters of what the build printed, for the log when it fails. */
function tail(child: ChildProcess): () => string {
  let kept = '';
  const add = (chunk: unknown): void => {
    kept = (kept + String(chunk)).slice(-4000);
  };
  child.stdout?.on('data', add);
  child.stderr?.on('data', add);
  return () => kept;
}

/**
 * Builds a copy of the project at `root` into a temporary folder. On success the caller reads the output and
 * then calls `done`, which removes the folder; on failure the folder is already gone.
 */
export async function buildInTemporary(
  root: string,
  outputDirectory: string,
  seams: SeoBuildSeams,
  signal: AbortSignal,
): Promise<Result<BuildFolder, GeneratedProblem>> {
  assert(path.isAbsolute(root), 'A project root is absolute');
  // The real path, because Astro compares the output folder with the folder it runs in, which the system reports by its
  // real path (`/private/var` on macOS, the long name on Windows).
  const folder = fs.realpathSync.native(fs.mkdtempSync(path.join(seams.temporaryRoot(), SEO_BUILD_PREFIX)));
  assert(!folder.startsWith(root + path.sep), 'The temporary build is outside the project');
  const remove = (): Promise<void> =>
    fs.promises.rm(folder, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 }).catch((failure: unknown) => {
      console.warn('A temporary build folder could not be removed.', String(failure));
    });
  try {
    const site = placeWorkspace(root, path.join(folder, 'site'));
    const out = path.join(site, OUTPUT_FOLDER);
    if (!copyProject(root, site, outputDirectory)) {
      await remove();
      return err('too-large');
    }
    if (signal.aborted) {
      await remove();
      return err('cancelled');
    }
    const child = seams.start(site, out, root);
    if (child === undefined) {
      await remove();
      return err('build-failed');
    }
    const printed = tail(child);
    const outcome = await exited(child, seams.timeoutMs, signal);
    if (outcome !== 'ok') {
      console.warn('The temporary build did not finish.', outcome, printed());
      await remove();
      return err(outcome);
    }
    const built = path.relative(site, out).split(path.sep).join('/');
    return ok({ out: path.join(site, ...builtDirectory(site, built).split('/')), done: remove });
  } catch (failure: unknown) {
    console.warn('The temporary build could not run.', String(failure));
    await remove();
    return err('build-failed');
  }
}

export const DEFAULT_TEMPORARY_ROOT = (): string => os.tmpdir();
