// Formatting a file with the project's own Prettier (shared/ipc/codeIntel.ts, `code:format`). Two halves:
//
//   - `formatWithProjectPrettier` runs inside a short-lived utility process (formatProcess.ts). It loads the Prettier
//     the project depends on, from the project's node_modules, and lets it decide everything: the project's config
//     and plugins, its .prettierignore, the parser for the file's name. That is the project's code running, as the
//     preview already runs it, so it never runs in the main process.
//   - `formatInUtilityProcess` is the main process's side: it starts that process, hands it the text, and stops it
//     past CODE_FORMAT_LIMITS.timeoutMs, so a plugin that hangs costs a message, never a frozen editor.
//
// A project uses Prettier when its package.json depends on it directly. A Prettier that only arrived as another
// package's dependency is not the project's choice, so it is left alone, as an editor extension leaves it.
import * as fs from 'node:fs';
import { createRequire } from 'node:module';
import * as path from 'node:path';
import type { ForkOptions } from 'electron';
import { assert } from '../../../shared/core/assert';
import { pathText, record, text } from '../../../shared/core/boundary';
import { installFolders } from '../installFolders';
import { CODE_FORMAT_LIMITS, CODE_INTEL_LIMITS, parseCodeFormatReply, type CodeFormatReply } from '../../../shared/ipc/codeIntel';

/** What the formatting process is asked: the project's folder, the file's absolute path and the editor's text. */
export interface FormatJob {
  readonly root: string;
  readonly file: string;
  readonly text: string;
}

/** A job as the formatting process receives it from main: checked like any message that crosses a process. */
export function parseFormatJob(input: unknown): FormatJob {
  const source = record(input);
  const job = { root: pathText(source['root']), file: pathText(source['file']), text: text(source['text']) };
  if (job.text.length > CODE_INTEL_LIMITS.documentCharsMax) {
    throw new Error('Formatting: the text exceeds its bound');
  }
  if (!path.isAbsolute(job.root) || !job.file.startsWith(job.root + path.sep)) {
    throw new Error('Formatting: the file is inside the project folder');
  }
  return job;
}

/** The parts of Prettier's API used here, checked when the module loads (`prettierApi`). */
interface PrettierApi {
  readonly format: (text: string, options: Readonly<Record<string, unknown>>) => unknown;
  readonly resolveConfig: (file: string, options: Readonly<Record<string, unknown>>) => unknown;
  readonly getFileInfo: (file: string, options: Readonly<Record<string, unknown>>) => unknown;
}

const PRETTIER_IGNORE = '.prettierignore';

export async function formatWithProjectPrettier(job: FormatJob): Promise<CodeFormatReply> {
  assert(path.isAbsolute(job.root), 'Formatting: the project folder is absolute');
  assert(job.file.startsWith(job.root + path.sep), 'Formatting: the file is inside the project');
  if (!dependsOnPrettier(job.root)) {
    return { kind: 'no-prettier' };
  }
  const prettier = loadProjectPrettier(job.root);
  if (prettier === undefined) {
    return { kind: 'no-prettier' };
  }
  try {
    const config = await prettier.resolveConfig(job.file, { editorconfig: true });
    const options = isRecord(config) ? config : {};
    const ignorePath = path.join(job.root, PRETTIER_IGNORE);
    const info = await prettier.getFileInfo(job.file, {
      ...(fs.existsSync(ignorePath) ? { ignorePath } : {}),
      ...(options['plugins'] === undefined ? {} : { plugins: options['plugins'] }),
    });
    const fileInfo = isRecord(info) ? info : {};
    if (fileInfo['ignored'] === true) {
      return { kind: 'ignored' };
    }
    if (typeof fileInfo['inferredParser'] !== 'string') {
      return { kind: 'unsupported' };
    }
    const formatted = await prettier.format(job.text, { ...options, filepath: job.file });
    if (typeof formatted !== 'string') {
      return { kind: 'failed', message: 'Prettier returned no text.' };
    }
    if (formatted.length > CODE_INTEL_LIMITS.documentCharsMax) {
      return { kind: 'failed', message: 'The formatted text is longer than the editor takes.' };
    }
    return formatted === job.text ? { kind: 'unchanged' } : { kind: 'formatted', text: formatted };
  } catch (error: unknown) {
    return syntaxOrFailure(error);
  }
}

/**
 * Whether the project's package.json names Prettier among its own dependencies, or its workspace's does: a workspace
 * often keeps its formatter at the root alone. A Prettier that is only some other package's dependency is not the
 * project's, though a hoisted install would let it load.
 */
function dependsOnPrettier(root: string): boolean {
  return installFolders(root).some(namesPrettier);
}

function namesPrettier(folder: string): boolean {
  let manifest: unknown;
  try {
    manifest = JSON.parse(fs.readFileSync(path.join(folder, 'package.json'), 'utf8'));
  } catch {
    return false;
  }
  if (!isRecord(manifest)) {
    return false;
  }
  return ['dependencies', 'devDependencies'].some((field) => {
    const list = manifest[field];
    return isRecord(list) && Object.hasOwn(list, 'prettier');
  });
}

function isRecord(input: unknown): input is Readonly<Record<string, unknown>> {
  return input !== null && typeof input === 'object' && !Array.isArray(input);
}

/**
 * The project's Prettier, loaded from its node_modules; undefined when it is not installed or not Prettier's API. It is
 * loaded through `require`, as this file is compiled to CommonJS: Prettier 2 is CommonJS, and Prettier 3 ships a
 * CommonJS entry (`index.cjs`) with the same asynchronous API.
 */
function loadProjectPrettier(root: string): PrettierApi | undefined {
  let loaded: unknown;
  try {
    loaded = createRequire(path.join(root, 'package.json'))('prettier');
  } catch {
    return undefined;
  }
  return prettierApi(loaded);
}

function prettierApi(api: unknown): PrettierApi | undefined {
  if (!isRecord(api)) {
    return undefined;
  }
  const { format, resolveConfig, getFileInfo } = api;
  if (typeof format !== 'function' || typeof resolveConfig !== 'function' || typeof getFileInfo !== 'function') {
    return undefined;
  }
  // Each call keeps Prettier's own `this`; what comes back is checked by the caller, so it is taken as unknown.
  const call = (args: readonly unknown[], method: unknown): unknown => {
    assert(typeof method === 'function', 'Formatting: a Prettier method is a function');
    const result: unknown = Reflect.apply(method, api, args);
    return result;
  };
  return {
    format: (text, options) => call([text, options], format),
    resolveConfig: (file, options) => call([file, options], resolveConfig),
    getFileInfo: (file, options) => call([file, options], getFileInfo),
  };
}

/** A parse error names its line (Prettier's `loc`); anything else is a failure, said in Prettier's first line. */
function syntaxOrFailure(error: unknown): CodeFormatReply {
  const message = firstLine(error instanceof Error ? error.message : String(error));
  const location = isRecord(error) ? error['loc'] : undefined;
  if (isRecord(location)) {
    const start = location['start'];
    const line = isRecord(start) ? start['line'] : undefined;
    return { kind: 'syntax', message, line: typeof line === 'number' && Number.isSafeInteger(line) && line > 0 ? line : undefined };
  }
  return { kind: 'failed', message };
}

/** A message's first line, without Prettier's code frame, within the contract's bound. */
function firstLine(message: string): string {
  const line = (message.split('\n')[0] ?? '').trim();
  return line.slice(0, CODE_INTEL_LIMITS.messageCharsMax) || 'Prettier could not format this file.';
}

/** What is used of a forked utility process (Electron's, or a stand-in in tests). */
export interface FormatChild {
  postMessage(message: unknown): void;
  on(event: 'message', listener: (message: unknown) => void): unknown;
  once(event: 'exit', listener: () => void): unknown;
  kill(): boolean;
}

export interface FormatUtility {
  readonly fork: (module: string, args: string[], options: ForkOptions) => FormatChild;
}

/** Formats in a fresh utility process, stopped past the time limit. Every way it ends answers exactly once. */
export function formatInUtilityProcess(utility: FormatUtility, job: FormatJob, options: { readonly timeoutMs?: number } = {}): Promise<CodeFormatReply> {
  const timeoutMs = options.timeoutMs ?? CODE_FORMAT_LIMITS.timeoutMs;
  assert(timeoutMs > 0, 'Formatting: a time limit is positive');
  return new Promise((resolve) => {
    let settled = false;
    // The project's folder is the process's own, as a `prettier` command started there has it: plugins named in the
    // config are found from it.
    const child = utility.fork(path.join(__dirname, 'formatProcess.js'), [], { serviceName: 'Stacki Prettier', cwd: job.root, stdio: 'ignore' });
    const finish = (reply: CodeFormatReply): void => {
      if (settled) {
        return;
      }
      settled = true;
      clearTimeout(timer);
      child.kill();
      resolve(reply);
    };
    const timer = setTimeout(() => finish({ kind: 'failed', message: `Prettier took longer than ${Math.round(timeoutMs / 1000)} seconds.` }), timeoutMs);
    child.on('message', (message) => {
      try {
        finish(parseCodeFormatReply(message));
      } catch {
        finish({ kind: 'failed', message: 'Prettier answered with something unreadable.' });
      }
    });
    child.once('exit', () => finish({ kind: 'failed', message: 'Prettier stopped before it answered.' }));
    child.postMessage(job);
  });
}
