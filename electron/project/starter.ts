import fs from 'fs';
import path from 'path';
import { spawn } from 'child_process';

import { toRecord } from '../../shared/core/record';
import { commandNeedsShell } from '../lib/platform';
import { stopProcessTree } from '../lib/nodeTools';
import { scaffolderManager, type CreatePackageManager, type PackageManager } from '../../shared/properties/packageManager';

// Starting a site from a starter.
//
// The framework publishes its own scaffolder, so the app runs that rather than
// copying files itself: `npm create lumos@latest my-site`. It is the command
// the framework's own documentation gives, which means a site started here is
// the same site as one started in a terminal — and when the starter changes
// what a new site needs, the change arrives without this app being rebuilt.
//
// What it leaves behind is files: no history, and no remote pointing at a
// repository the user cannot push to. So the first commit is made here, of the
// starter as it stands, which is what they are actually starting from.

const isWin = process.platform === 'win32';

interface Starter {
  readonly label: string;
  readonly create: string;
}

const STARTERS: Record<string, Starter> = {
  lumos: {
    // i18n-ignore: starter template name: a product term.
    label: 'Lumos',
    // Pinned to `@latest` rather than a version: the scaffolder is downloaded
    // per run, and a site started today should be started from today's.
    create: 'lumos@latest',
  },
};

// A folder name has to be a folder name; the site can be renamed later, but not
// out of a directory that already exists. It goes on a command line, so a leading
// dash, which a scaffolder would read as one of its options, is refused.
const NAME_RE = /^(?!-)[A-Za-z0-9._-]+$/;

type OnLog = (text: string) => void;

// A scaffolder only downloads a template, so a run this long has stalled, and the wizard
// cannot be closed while it waits.
const RUN_TIMEOUT_MS = 5 * 60 * 1000;
// How long a stopped run may take to end its tree before the stop settles anyway; `taskkill /T /F` ends one in well
// under a second, so this only bounds a process that will not die.
const STOPPED_WAIT_MS = 10_000;
// How long an ended run may take to hand over the output still in its pipes. They close at once unless something it
// started lives on and holds them open; that is not waited for.
const LAST_OUTPUT_WAIT_MS = 1_000;
/** The message of the error a stopped run rejects with, so a caller can tell a cancel from a failure. */
export const RUN_CANCELLED = 'The command was cancelled.';

/** A caller that must be able to stop a run, or give it more (or less) time than a scaffolder needs. */
interface RunOptions {
  readonly signal?: AbortSignal;
  readonly timeoutMs?: number;
  /** Variables added for this run only (a package manager's own switches, such as Yarn's scripts setting). */
  readonly env?: Readonly<Record<string, string>>;
}

const run = (cmd: string, args: readonly string[], cwd: string, onLog?: OnLog, options: RunOptions = {}): Promise<string> =>
  new Promise((resolve, reject) => {
    let proc;
    try {
      proc = spawn(cmd, [...args], {
        cwd,
        // On Windows a package manager needs a shell to be found (commandNeedsShell).
        shell: commandNeedsShell(cmd),
        // Its own process group, so a stalled run is stopped with what it started.
        detached: !isWin,
        env: {
          ...process.env,
          ...options.env,
          GIT_TERMINAL_PROMPT: '0',
          FORCE_COLOR: '0',
          NO_COLOR: '1',
          CI: '1', // npm asks before downloading a scaffolder; nobody is here to answer
        },
      });
    } catch (error: unknown) {
      reject(new Error(`Could not run ${cmd}: ${error instanceof Error ? error.message : String(error)}`));
      return;
    }
    const child = proc;
    const timeoutMs = options.timeoutMs ?? RUN_TIMEOUT_MS;
    // A stopped run settles only once its tree has let go of the folder, or after STOPPED_WAIT_MS at most. Why: the
    // caller puts the folder back next (a package change restores node_modules), and on Windows a process that
    // `taskkill` is still ending keeps its working folder and open files locked (EBUSY), and may still write.
    let stopping: Error | undefined;
    let closed = false;
    child.once('close', () => {
      closed = true;
    });
    const stop = (reason: Error): void => {
      clearTimeout(timer);
      if (stopping !== undefined) {
        return;
      }
      stopping = reason;
      if (closed) {
        reject(reason);
        return;
      }
      stopProcessTree(child);
      const settle = setTimeout(() => reject(reason), STOPPED_WAIT_MS);
      // `close` comes after `exit`, once every process that inherited the output pipes (the tree under a shell) has
      // ended, so it is the moment nothing of the run is left.
      child.once('close', () => {
        clearTimeout(settle);
        reject(reason);
      });
    };
    const timer = setTimeout(() => {
      stop(new Error(`${path.basename(cmd)} ${args[0] ?? ''} took over ${Math.round(timeoutMs / 60000)} minutes and was stopped.`));
    }, timeoutMs);
    // Cancel stops the whole process tree; the `exit` that follows is then ignored by the promise.
    const cancel = (): void => {
      stop(new Error(RUN_CANCELLED));
    };
    if (options.signal?.aborted === true) {
      cancel();
    } else {
      options.signal?.addEventListener('abort', cancel, { once: true });
    }
    let tail = '';
    const onOut = (chunk: { toString(): string }): void => {
      // Progress spinners are drawn with cursor moves and line clears; strip
      // them so the log pane reads as the plain text it renders.
      const text = chunk
        .toString()
        .replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '')
        .replace(/\r/g, '\n');
      tail = (tail + text).slice(-4000);
      onLog?.(text);
    };
    proc.stdout.on('data', onOut);
    proc.stderr.on('data', onOut);
    proc.on('error', (error: Error) => {
      clearTimeout(timer);
      const code = toRecord(error)?.['code'];
      reject(
        new Error(
          code === 'ENOENT'
            ? path.basename(cmd).startsWith('npm')
              ? 'npm could not be found. Install Node.js (which includes npm) and try again.'
              : `${cmd} could not be found. Install it and try again.`
            : `Could not run ${cmd}: ${error.message}`,
        ),
      );
    });
    proc.on('exit', (code) => {
      clearTimeout(timer);
      if (stopping !== undefined) {
        return; // The stop settles the promise, once the tree has closed.
      }
      const settle = (): void => {
        clearTimeout(waiting);
        if (code === 0) {
          resolve(tail);
        } else {
          reject(new Error(`${cmd} ${args[0] ?? ''} exited with code ${code}.\n\n${tail}`));
        }
      };
      // The last output, which is where the error is, can still be in the pipe when a program has ended.
      const waiting = setTimeout(settle, LAST_OUTPUT_WAIT_MS);
      child.once('close', settle);
    });
  });

interface CreateStarterOptions {
  readonly starter?: string;
  readonly parentPath?: string;
  readonly name?: string;
  /** The manager the person chose; it decides what runs the scaffolder (scaffolderManager). */
  readonly manager?: PackageManager;
  /** Run instead of the scaffolding manager, so a test needs no network. */
  readonly program?: string;
  readonly onLog?: OnLog;
}

/** A scaffolder run: its template, the folder it fills, its own flags, and flags for npm itself. */
interface ScaffolderRun {
  readonly manager: CreatePackageManager;
  readonly template: string;
  readonly folder: string;
  readonly flags: readonly string[];
  readonly npmFlags?: readonly string[];
}

// Only npm needs `--` before the scaffolder's own flags. `pnpm create` and `bun create` pass everything after the template
// on as it is, so a `--` would reach the scaffolder as an argument.
export function scaffolderArguments({ manager, template, folder, flags, npmFlags = [] }: ScaffolderRun): readonly string[] {
  switch (manager) {
    case 'npm':
      return ['create', template, folder, ...npmFlags, '--', ...flags];
    case 'pnpm':
    case 'bun':
      return ['create', template, folder, ...flags];
    default: {
      const exhaustive: never = manager;
      return exhaustive;
    }
  }
}

/**
 * Runs a starter's scaffolder in `parentPath` to make `parentPath/name`.
 * Installing what it needs and its first commit (`startSiteHistory`) are the
 * caller's — this is the part that has to be right before anything is
 * installed into it.
 */
async function createStarter({ starter = 'lumos', parentPath, name, manager = 'npm', program, onLog }: CreateStarterOptions = {}): Promise<{
  ok: boolean;
  projectPath: string;
}> {
  const template = STARTERS[starter];
  if (!template) {
    throw new Error(`${starter} is not a starter this app knows.`);
  }
  const directory = newSiteDirectory(parentPath, name);
  const folder = path.basename(directory);

  const scaffolder = scaffolderManager(manager);
  onLog?.(`> ${scaffolder} create ${template.create} ${folder}\n\n`);
  // `--no-install`: the app installs afterwards, where a failure is an error the wizard can show rather than a line in
  // a log that scrolled past. `--yes` is npm's own: nobody can answer its download question.
  const argumentsList = scaffolderArguments({ manager: scaffolder, template: template.create, folder, flags: ['--no-install'], npmFlags: ['--yes'] });
  await run(program ?? scaffolder, argumentsList, path.dirname(directory), onLog);

  if (!fs.existsSync(path.join(directory, 'package.json'))) {
    throw new Error('The starter finished but there is no package.json in it.');
  }

  // The package is the site, so it takes the site's name. The scaffolder does
  // this too; doing it here is what makes it a promise this app keeps rather
  // than one it hopes for.
  try {
    const file = path.join(directory, 'package.json');
    const raw: unknown = JSON.parse(fs.readFileSync(file, 'utf8'));
    const pkg = toRecord(raw);
    if (pkg) {
      pkg['name'] = folder.toLowerCase().replace(/[^a-z0-9._-]+/g, '-');
      fs.writeFileSync(file, `${JSON.stringify(pkg, null, 2)}\n`, 'utf8');
    }
  } catch {
    /* an unusual package.json is not worth failing the site over */
  }

  return { ok: true, projectPath: directory };
}

/**
 * Gives a new site a history of its own: one commit of the site as it stands.
 * The caller runs it after the install, so the lockfile is part of that commit.
 */
async function startSiteHistory(directory: string, label: string, onLog?: OnLog): Promise<void> {
  // A scaffolder that started a history of its own has already done this, and
  // its first commit is the one to keep.
  if (fs.existsSync(path.join(directory, '.git'))) {
    return;
  }
  onLog?.('\n> starting a history for this site\n');
  try {
    await run('git', ['init', '-b', 'main'], directory);
    await run('git', ['add', '-A'], directory);
    // A first-time Git installation has no author configured yet. Give only
    // this generated commit a neutral identity; do not change the user's
    // repository or global configuration behind their back.
    await run(
      'git',
      ['-c', 'user.name=Stacki', '-c', 'user.email=stacki@local.invalid', 'commit', '-m', `Start ${path.basename(directory)} from ${label}`],
      directory,
    );
  } catch (error: unknown) {
    // A site with no git still runs; say so rather than throwing it away.
    const reason = error instanceof Error ? error.message : String(error);
    onLog?.(`\n(could not start a git history: ${reason})\n`);
  }
}

/**
 * The folder a new site gets, `parentPath/name`, which must not exist yet. The
 * starter and the Astro wizard both use it, so the name rules and their
 * messages are the same in either flow.
 */
function newSiteDirectory(parentPath: string | undefined, name: string | undefined): string {
  if (!parentPath || !fs.existsSync(parentPath)) {
    throw new Error('Choose where the site should go first.');
  }
  const folder = String(name || '').trim();
  if (!folder) {
    throw new Error('Give the site a name.');
  }
  if (!NAME_RE.test(folder)) {
    throw new Error('Use letters, numbers, dashes, dots or underscores for the folder name, not starting with a dash.');
  }
  const directory = path.join(parentPath, folder);
  if (fs.existsSync(directory)) {
    throw new Error(`${folder} already exists in that folder.`);
  }
  return directory;
}

export { createStarter, newSiteDirectory, run as runCreateCommand, startSiteHistory, STARTERS };
