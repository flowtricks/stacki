// Runs the project's own formatter over one text (docs/formatting.md, "Where the formatter runs, and its bounds"):
// the package's own bin entry, read from its package.json rather than the `.bin` shim, under the resolved Node, with
// the project as working directory, the text on stdin and the answer on stdout. The formatter writes nothing; Stacki
// applies its answer as an edit. Every run is bounded in time and output, and its process tree is stopped at a bound.

import { spawn } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { assert } from '../../../shared/core/assert';
import { toRecord } from '../../../shared/core/record';
import { err, ok } from '../../../shared/core/result';
import { FORMAT_LIMITS, formatDetail, runBoundsFor, type FormatTextReply } from '../../../shared/ipc/formatting';
import type { FormatterRunner } from '../../../shared/properties/formatting/formatterRegistry';
import { installedPackageFolder } from '../../lib/installFolders';
import { isPathWithin } from '../../lib/platform';
import { resolveNodeBin, stopProcessTree } from '../../lib/nodeTools';

/** One run: which package's bin, its arguments, the text, and the project it runs in. */
export interface FormatRun {
  readonly root: string;
  readonly runner: FormatterRunner;
  readonly arguments: readonly string[];
  readonly text: string;
}

/** What starts the process, handed in so tests run a stand-in formatter without a project. */
export interface FormatProcessHost {
  readonly nodeBin: () => string | undefined;
}

const DEFAULT_HOST: FormatProcessHost = { nodeBin: resolveNodeBin };
const running = new Map<string, number>();

/** The package's bin entry inside its folder, or undefined when it is not installed or names a file outside it. */
export function binEntry(root: string, runner: FormatterRunner): string | undefined {
  const folder = installedPackageFolder(root, runner.packageName);
  if (folder === undefined) {
    return undefined;
  }
  let manifest: unknown;
  try {
    const source = fs.readFileSync(path.join(folder, 'package.json'), 'utf8');
    if (source.length > 1024 * 1024) {
      return undefined;
    }
    const parsed: unknown = JSON.parse(source);
    manifest = parsed;
  } catch {
    return undefined;
  }
  const bin = toRecord(manifest)?.['bin'];
  const relative = typeof bin === 'string' ? bin : toRecord(bin)?.[runner.bin];
  if (typeof relative !== 'string' || relative.length === 0) {
    return undefined;
  }
  const entry = path.resolve(folder, relative);
  if (!isPathWithin(folder, entry)) {
    return undefined;
  }
  return fs.existsSync(entry) ? entry : undefined;
}

/** Formats `run.text`; every failure is a value, so a save that asked can go on without it. */
export async function runFormatter(run: FormatRun, host: FormatProcessHost = DEFAULT_HOST): Promise<FormatTextReply> {
  const entry = binEntry(run.root, run.runner);
  if (entry === undefined) {
    return err({ code: 'not-installed' });
  }
  const node = host.nodeBin();
  if (node === undefined) {
    return err({ code: 'node-missing' });
  }
  const active = running.get(run.root) ?? 0;
  if (active < FORMAT_LIMITS.concurrentRunsMax) {
    running.set(run.root, active + 1);
  } else {
    return err({ code: 'busy' });
  }
  try {
    return await spawnFormatter(node, [entry, ...run.arguments], run);
  } finally {
    const left = (running.get(run.root) ?? 1) - 1;
    assert(left >= 0, 'runFormatter: a run ends once');
    if (left === 0) {
      running.delete(run.root);
    } else {
      running.set(run.root, left);
    }
  }
}

/** Starts `command` and settles with its bounded answer. Exported for the tests' stand-in formatter. */
/** The bounds of one run; FORMAT_LIMITS unless a test shortens them to reach them quickly. */
export type RunBounds = ReturnType<typeof runBoundsFor>;

export function spawnFormatter(
  command: string,
  argv: readonly string[],
  run: Pick<FormatRun, 'root' | 'text'>,
  bounds: RunBounds = runBoundsFor(run.text.length),
): Promise<FormatTextReply> {
  assert(bounds.timeoutMs > 0, 'spawnFormatter: a run has time');
  assert(bounds.outputBytesMax > 0, 'spawnFormatter: a run may print');
  return new Promise((resolve) => {
    // A child of Electron that inherits ELECTRON_RUN_AS_NODE runs Electron as Node, not the project's Node.
    const environment: NodeJS.ProcessEnv = Object.fromEntries(Object.entries(process.env).filter(([name]) => name !== 'ELECTRON_RUN_AS_NODE'));
    environment['NO_COLOR'] = '1';
    environment['FORCE_COLOR'] = '0';
    const child = spawn(command, [...argv], {
      cwd: run.root,
      stdio: ['pipe', 'pipe', 'pipe'],
      detached: process.platform !== 'win32',
      windowsHide: true,
      env: environment,
    });
    const chunks: Buffer[] = [];
    let outputBytes = 0;
    let stderr = '';
    let settled = false;
    const finish = (reply: FormatTextReply): void => {
      if (settled) {
        return;
      }
      settled = true;
      clearTimeout(timer);
      resolve(reply);
    };
    const stop = (reply: FormatTextReply): void => {
      stopProcessTree(child);
      finish(reply);
    };
    const timer = setTimeout(() => stop(err({ code: 'timeout' })), bounds.timeoutMs);
    child.stdout.on('data', (chunk: Buffer) => {
      outputBytes += chunk.length;
      if (outputBytes > bounds.outputBytesMax) {
        stop(err({ code: 'output-too-large' }));
        return;
      }
      chunks.push(chunk);
    });
    child.stderr.on('data', (chunk: Buffer) => {
      stderr = (stderr + chunk.toString('utf8')).slice(-FORMAT_LIMITS.stderrCharsMax);
    });
    child.on('error', () => finish(err({ code: 'failed' })));
    // A formatter that exits before reading all of stdin closes the pipe; its exit code says what went wrong.
    child.stdin.on('error', () => undefined);
    child.on('close', (code) => {
      if (code === 0) {
        finish(parsedOutput(Buffer.concat(chunks), run.text));
      } else {
        const detail = formatDetail(withoutPaths(stderr, run.root));
        finish(err({ code: 'failed', ...(detail.length > 0 ? { detail } : {}) }));
      }
    });
    child.stdin.end(run.text, 'utf8');
  });
}

/** The formatter's stdout as text: strict UTF-8, no NUL, and not empty for input that had something in it. */
export function parsedOutput(output: Buffer, input: string): FormatTextReply {
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(output);
  } catch {
    return err({ code: 'output-invalid' });
  }
  if (text.includes('\0')) {
    return err({ code: 'output-invalid' });
  }
  if (text.trim().length === 0) {
    return input.trim().length === 0 ? ok({ text }) : err({ code: 'output-invalid' });
  }
  return ok({ text });
}

// The formatter's message names files by their absolute path; the toast says them relative to the project. On Windows
// the formatter may follow the root with `/` or `\` and may spell it with either separator, and a temporary or linked
// folder may be named by its real path, so every spelling of the root followed by either separator is taken out.
function withoutPaths(message: string, root: string): string {
  let result = message;
  for (const spelling of rootSpellings(root)) {
    for (const separator of ['/', '\\']) {
      result = result.split(`${spelling}${separator}`).join('');
    }
  }
  return result;
}

// At most four spellings: the root as given and its real path, each with its own and with forward separators.
function rootSpellings(root: string): readonly string[] {
  const spellings = new Set([root]);
  try {
    spellings.add(fs.realpathSync.native(root));
  } catch {
    // A root that cannot be resolved is only named as given.
  }
  for (const spelling of [...spellings]) {
    spellings.add(spelling.split(path.sep).join('/'));
  }
  // Longest first: a root is often the tail of its real path (`/var/…` inside `/private/var/…`), and taking the short
  // spelling out first would leave the real path's head behind.
  return [...spellings].filter((spelling) => spelling.length > 0).sort((first, second) => second.length - first.length);
}
