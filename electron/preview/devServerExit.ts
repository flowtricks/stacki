// How the project's dev server ended before it served a page, in words for the failure message (Diagnostics).
//
// Why: "Dev server exited before it was ready." alone told the person nothing. A server ended by a signal prints
// nothing of its own (the Linux out-of-memory killer sends SIGKILL), and a CLI that crashes may be found gone before
// its last words were read. The message now always says how it ended, with which command, and what else Stacki knows
// (the install on open that failed), so a report carries its cause.
//
// The verdict on an exit waits for the process's output to be read (`drainMsMax`): Node may emit `exit` before the
// last data of the child's stdout and stderr (its docs: "stdio streams might still be open"). The daemon's
// "Dev server running at" line, and a crash's error, are in that last data.
import * as path from 'node:path';
import { assert } from '../../shared/core/assert';
import type { DependencyInstallState } from '../../shared/ipc/dependencyInstall';

export const DEV_SERVER_EXIT_LIMITS = {
  /**
   * How long an exit's verdict waits for the process's output streams to close. They close at once unless a process it
   * started inherited them and lives on; that one's output is not waited for past this.
   */
  drainMsMax: 2_000,
} as const satisfies Record<string, number>;

export type DevServerEnding =
  | { readonly kind: 'exited'; readonly code: number }
  | { readonly kind: 'signalled'; readonly signal: string }
  | { readonly kind: 'spawn-failed'; readonly message: string };

/** The ending Node reports on `exit`: an exit code, or the signal that ended it (exactly one of the two is set). */
export function devServerEnding(code: number | undefined, signal: string | undefined): DevServerEnding {
  if (code !== undefined) {
    assert(Number.isSafeInteger(code), 'devServerEnding: an exit code is an integer');
    return { kind: 'exited', code };
  }
  assert(signal !== undefined, 'devServerEnding: a process with no exit code was ended by a signal');
  assert(signal.length > 0, 'devServerEnding: a signal has a name');
  return { kind: 'signalled', signal };
}

/** One sentence: how the process ended. */
export function describeDevServerEnding(ending: DevServerEnding): string {
  switch (ending.kind) {
    case 'exited':
      return `The dev server process ended with exit code ${ending.code}.`; // i18n-ignore: developer diagnostics text.
    case 'signalled': {
      if (ending.signal === 'SIGKILL') {
        return 'The dev server process was ended by SIGKILL, from outside it. On Linux this is most often the system running out of memory.'; // i18n-ignore: developer diagnostics text.
      }
      return `The dev server process was ended by ${ending.signal}.`; // i18n-ignore: developer diagnostics text.
    }
    case 'spawn-failed':
      return `The dev server process could not be started: ${ending.message}`; // i18n-ignore: developer diagnostics text.
    default: {
      const exhaustive: never = ending;
      return exhaustive;
    }
  }
}

/**
 * The command the server was started with, as the person could type it in the project folder: paths inside the project
 * are relative to it. The Node path stays whole: Diagnostics already shows it. `projectDirectories` are the project's
 * spellings: as opened and with its links resolved (the CLI's entry is found through realpath, so macOS's /var is
 * /private/var there).
 */
export function describeStartCommand(spawnArguments: readonly string[], projectDirectories: readonly string[]): string {
  assert(spawnArguments.length > 0, 'describeStartCommand: a spawn has a command');
  assert(projectDirectories.length > 0, 'describeStartCommand: the project has a folder');
  const roots = projectDirectories.map((directory) => path.resolve(directory));
  const shown = spawnArguments.map((argument, index) => {
    if (index === 0 || !path.isAbsolute(argument)) {
      return argument;
    }
    const root = roots.find((candidate) => argument.startsWith(candidate + path.sep));
    return root === undefined ? argument : path.relative(root, argument);
  });
  return shown.join(' ');
}

/** What the install on open adds to a failure: only one that failed, since the server then started on packages it left. */
export function describeInstallOnOpen(state: DependencyInstallState | undefined): string | undefined {
  if (state === undefined) {
    return undefined;
  }
  switch (state.kind) {
    case 'failed': {
      const words = state.detail.length > 0 ? `: ${state.detail}` : '.';
      return `The dependency install that ran when the project opened failed (${state.manager})${words} The preview started with the packages as they are.`; // i18n-ignore: developer diagnostics text.
    }
    case 'ready':
    case 'installing':
    case 'installed':
      return undefined;
    default: {
      const exhaustive: never = state;
      return exhaustive;
    }
  }
}

/** The section the failure message ends with: how it ended, the command, and the install on open when it failed. */
export function describeStartFailure(facts: {
  readonly ending: DevServerEnding | undefined;
  readonly command: string;
  readonly printedNothing: boolean;
  readonly installOnOpen: string | undefined;
}): string {
  const lines: string[] = [];
  if (facts.ending !== undefined) {
    lines.push(describeDevServerEnding(facts.ending));
  }
  if (facts.printedNothing) {
    lines.push('It printed nothing before it ended.'); // i18n-ignore: developer diagnostics text.
  }
  if (facts.installOnOpen !== undefined) {
    lines.push(facts.installOnOpen);
  }
  lines.push(`Command: ${facts.command}`); // i18n-ignore: developer diagnostics text.
  return lines.join('\n');
}
