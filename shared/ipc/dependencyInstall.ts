// The project's dependencies on open (Desktop only; Studio never installs): main checks whether `node_modules`
// matches package.json and the lockfile, and installs with the project's own package manager when it does not.
//
// `deps:ensure` (renderer to main) asks for that check, and starts the install when one is needed; it answers at once
// with the state. `deps:retry` starts a failed install again. `deps:output` answers the install's output so far.
// `deps:state` (main to renderer) says how it moves on. The renderer shows it as a toast; nothing waits on a button.
import { boolean, pathText, record, text } from '../core/boundary';
import { PACKAGE_MANAGERS, type PackageManager } from '../properties/packageManager';

export const DEPENDENCY_INSTALL_LIMITS = {
  /** Output kept per project: the end of a long install is the part that says what went wrong. */
  logCharsMax: 64_000,
  /** A failure's detail as the toast shows it. */
  detailCharsMax: 400,
  /** How long one install may run. */
  installMsMax: 10 * 60 * 1000,
} as const satisfies Record<string, number>;

/** Why the dependencies need installing. */
export const DEPENDENCY_NEEDS = ['missing', 'outdated'] as const;
export type DependencyNeed = (typeof DEPENDENCY_NEEDS)[number];

/** Why an install did not finish. */
export const DEPENDENCY_FAILURES = ['offline', 'manager-missing', 'failed'] as const;
export type DependencyFailure = (typeof DEPENDENCY_FAILURES)[number];

export type DependencyInstallState =
  /** Nothing to install, or a project with no package.json. */
  | { readonly kind: 'ready' }
  | { readonly kind: 'installing'; readonly manager: PackageManager; readonly need: DependencyNeed }
  /** An install that was running has finished; the panels that wait on it load now. */
  | { readonly kind: 'installed'; readonly manager: PackageManager }
  | { readonly kind: 'failed'; readonly manager: PackageManager; readonly failure: DependencyFailure; readonly detail: string };

export interface DependencyStateNotice {
  readonly projectPath: string;
  readonly state: DependencyInstallState;
}

function oneOf<T extends string>(values: readonly T[], input: unknown, field: string): T {
  const found = values.find((value) => value === input);
  if (found === undefined) {
    throw new Error(`DependencyInstallState.${field}: unknown value`);
  }
  return found;
}

export function parseDependencyInstallState(input: unknown): DependencyInstallState {
  const fields = record(input);
  const kind = fields['kind'];
  switch (kind) {
    case 'ready':
      return { kind };
    case 'installing':
      return { kind, manager: oneOf(PACKAGE_MANAGERS, fields['manager'], 'manager'), need: oneOf(DEPENDENCY_NEEDS, fields['need'], 'need') };
    case 'installed':
      return { kind, manager: oneOf(PACKAGE_MANAGERS, fields['manager'], 'manager') };
    case 'failed': {
      const detail = text(fields['detail']);
      if (detail.length > DEPENDENCY_INSTALL_LIMITS.detailCharsMax) {
        throw new Error('DependencyInstallState.detail: exceeds limit');
      }
      return {
        kind,
        manager: oneOf(PACKAGE_MANAGERS, fields['manager'], 'manager'),
        failure: oneOf(DEPENDENCY_FAILURES, fields['failure'], 'failure'),
        detail,
      };
    }
    default:
      throw new Error('DependencyInstallState.kind: expected ready, installing, installed or failed');
  }
}

export function parseDependencyStateNotice(input: unknown): DependencyStateNotice {
  const fields = record(input);
  const projectPath = pathText(fields['projectPath']);
  if (projectPath.length === 0) {
    throw new Error('DependencyStateNotice.projectPath: expected a folder');
  }
  return { projectPath, state: parseDependencyInstallState(fields['state']) };
}

export function parseDependencyOutput(input: unknown): { readonly log: string; readonly running: boolean } {
  const fields = record(input);
  const log = text(fields['log']);
  if (log.length > DEPENDENCY_INSTALL_LIMITS.logCharsMax) {
    throw new Error('DependencyOutput.log: exceeds limit');
  }
  return { log, running: boolean(fields['running']) };
}

/** Bounded detail for a failure: the end of what the package manager said. */
export function failureDetail(output: string): string {
  const trimmed = output.trim();
  const limit = DEPENDENCY_INSTALL_LIMITS.detailCharsMax;
  return trimmed.length <= limit ? trimmed : `…${trimmed.slice(-(limit - 1))}`;
}
