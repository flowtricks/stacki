// Runs one of the project's own tools as a child process (docs/lint-audits.md, "Running the tools"): the package's own
// bin entry under the resolved Node, the project as working directory, output read as it streams. A run ends at the
// caller's deadline or when its signal is aborted (a newer run of the same tool), and its whole process tree is
// stopped. The output is not capped: a project with many findings prints a long report, and that report is the
// person's content (AGENTS.md rule 11); the deadline bounds the run.
import { spawn } from 'node:child_process';
import { assert } from '../../../shared/core/assert';
import { LINT_AUDITS_LIMITS } from '../../../shared/properties/lintAudits/lintAuditsLimits';
import { stopProcessTree } from '../../lib/nodeTools';

export interface ToolProcessRequest {
  readonly command: string;
  readonly argv: readonly string[];
  readonly cwd: string;
  readonly deadlineMs: number;
  readonly signal: AbortSignal;
  /** Variables for this run only, on top of the app's environment. */
  readonly env?: Readonly<Record<string, string>>;
  /** Each piece of output as it arrives, for a caller that shows progress. */
  readonly onOutput?: (text: string) => void;
}

export type ToolProcessOutcome =
  | { readonly kind: 'exited'; readonly code: number; readonly stdout: string; readonly stderr: string }
  | { readonly kind: 'timeout' }
  | { readonly kind: 'cancelled' }
  | { readonly kind: 'failed'; readonly detail: string };

/** Starts the command and settles once with how it ended. Never rejects. */
export function runToolProcess(request: ToolProcessRequest): Promise<ToolProcessOutcome> {
  assert(request.deadlineMs > 0, 'runToolProcess: a run has time');
  return new Promise((resolve) => {
    if (request.signal.aborted) {
      resolve({ kind: 'cancelled' });
      return;
    }
    // A child of Electron that inherits ELECTRON_RUN_AS_NODE runs Electron as Node, not the project's Node.
    const environment: NodeJS.ProcessEnv = Object.fromEntries(Object.entries(process.env).filter(([name]) => name !== 'ELECTRON_RUN_AS_NODE'));
    environment['NO_COLOR'] = '1';
    environment['FORCE_COLOR'] = '0';
    for (const [name, value] of Object.entries(request.env ?? {})) {
      environment[name] = value;
    }
    const child = spawn(request.command, [...request.argv], {
      cwd: request.cwd,
      stdio: ['ignore', 'pipe', 'pipe'],
      detached: process.platform !== 'win32',
      windowsHide: true,
      env: environment,
    });
    const stdout: Buffer[] = [];
    let stderr = '';
    let settled = false;
    const finish = (outcome: ToolProcessOutcome): void => {
      if (settled) {
        return;
      }
      settled = true;
      clearTimeout(timer);
      request.signal.removeEventListener('abort', onAbort);
      resolve(outcome);
    };
    const stop = (outcome: ToolProcessOutcome): void => {
      stopProcessTree(child);
      finish(outcome);
    };
    const onAbort = (): void => stop({ kind: 'cancelled' });
    const timer = setTimeout(() => stop({ kind: 'timeout' }), request.deadlineMs);
    request.signal.addEventListener('abort', onAbort, { once: true });
    child.stdout.on('data', (chunk: Buffer) => {
      stdout.push(chunk);
      request.onOutput?.(chunk.toString('utf8'));
    });
    child.stderr.on('data', (chunk: Buffer) => {
      // Only the tail is kept: it is the tool's complaint, shown as one line of a toast.
      stderr = (stderr + chunk.toString('utf8')).slice(-LINT_AUDITS_LIMITS.detailCharsMax * 8);
    });
    child.on('error', (error) => finish({ kind: 'failed', detail: error.message }));
    child.on('close', (code) => {
      finish({ kind: 'exited', code: code ?? 1, stdout: Buffer.concat(stdout).toString('utf8'), stderr });
    });
  });
}

/** The tool's first meaningful line of complaint, without the project's own path, short enough for a toast. */
export function complaintOf(stderr: string, root: string): string {
  const line = stderr
    .split(/\r?\n/)
    .map((entry) => entry.trim())
    .find((entry) => entry.length > 0 && !entry.startsWith('at '));
  const text = (line ?? '').split(`${root}/`).join('').split(`${root}\\`).join('');
  return text.length > LINT_AUDITS_LIMITS.detailCharsMax ? `${text.slice(0, LINT_AUDITS_LIMITS.detailCharsMax)}…` : text;
}
