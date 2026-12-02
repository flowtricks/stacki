// The Packages screen's health, one line per check (owner, 2026-12-02): Astro's version, package updates and the
// security check each say their own state and when they last ran, so turning the security check on always leaves a
// visible answer ("No known security issues" or "2 security issues") instead of a bare "Last checked". Problems that
// stop the site running (Node.js, the package manager, packages that need a look) come from projectHealth() and are
// listed first. The summary pill's counts come from the same facts, so the pill and the detail never disagree.
import { assert } from '../../core/assert';
import type { PackagesState } from './packagesContract';
import { healthTone, projectHealth, type HealthRow } from './projectHealth';
import { updateKindOf } from './semver';

/** Where one online check stands: not allowed, allowed but never run, its last run failed, or done. */
export type CheckState =
  | { readonly kind: 'off' }
  | { readonly kind: 'unchecked' }
  /** `at`: the last run that worked, when there was one. */
  | { readonly kind: 'failed'; readonly at: number | undefined }
  | { readonly kind: 'done'; readonly at: number };

export type AstroLine =
  | { readonly kind: 'missing' }
  | {
      readonly kind: 'installed';
      readonly installed: string;
      readonly check: CheckState;
      /** The newest Astro when updates were checked and it is newer than the installed one. */
      readonly newer: { readonly version: string; readonly major: boolean } | undefined;
    };

export interface HealthChecks {
  /** What stops the site running or needs a look, in projectHealth's order; never the online checks' own rows. */
  readonly problems: readonly HealthRow[];
  readonly astro: AstroLine;
  readonly updates: { readonly check: CheckState; readonly small: number; readonly major: number };
  readonly security: { readonly check: CheckState; readonly count: number; readonly direct: number };
}

export type SummaryTone = 'calm' | 'update' | 'problem';

export interface HealthSummary {
  readonly tone: SummaryTone;
  readonly security: number;
  readonly problems: number;
  readonly updates: number;
  /** Both online checks ran and found nothing: only then may the pill say "All good". */
  readonly allChecked: boolean;
}

/** The rows of projectHealth() that are not one of the three check lines. */
const CHECK_ROWS: ReadonlySet<HealthRow['kind']> = new Set([
  'security',
  'security-failed',
  'astro-missing',
  'astro-update',
  'updates',
  'updates-failed',
  'updates-unchecked',
  'security-unchecked',
]);

function checkOf(consent: PackagesState['online']['updates'], run: { readonly at: number | undefined; readonly failed: boolean }): CheckState {
  const { at, failed } = run;
  if (consent !== 'allowed') {
    return { kind: 'off' };
  }
  if (failed) {
    return { kind: 'failed', at };
  }
  return at === undefined ? { kind: 'unchecked' } : { kind: 'done', at };
}

function astroLine(state: PackagesState, check: CheckState): AstroLine {
  const { installed, latest } = state.astro;
  if (installed === undefined) {
    return { kind: 'missing' };
  }
  if (check.kind !== 'done' || latest === undefined) {
    return { kind: 'installed', installed, check, newer: undefined };
  }
  const update = updateKindOf(installed, latest);
  const newer = update === 'small' || update === 'major' ? { version: latest, major: update === 'major' } : undefined;
  return { kind: 'installed', installed, check, newer };
}

export function healthChecks(state: PackagesState): HealthChecks {
  const online = state.online;
  const updatesCheck = checkOf(online.updates, { at: online.updatesCheckedAt, failed: online.updatesFailed });
  const securityCheck = checkOf(online.security, { at: online.securityCheckedAt, failed: online.securityFailed });
  let small = 0;
  let major = 0;
  if (updatesCheck.kind === 'done') {
    for (const row of state.packages) {
      if (row.name !== 'astro' && row.latest.kind === 'checked') {
        if (row.latest.update === 'small') {
          small += 1;
        } else if (row.latest.update === 'major') {
          major += 1;
        }
      }
    }
  }
  const found = securityCheck.kind === 'done';
  const count = found ? online.advisories.length + online.advisoriesMore : 0;
  const direct = found ? online.advisories.filter((advisory) => advisory.direct).length : 0;
  assert(direct <= count, 'healthChecks: direct warnings are among all warnings');
  const problems = projectHealth(state).rows.filter((row) => !CHECK_ROWS.has(row.kind));
  assert(
    problems.every((row) => !CHECK_ROWS.has(row.kind)),
    'healthChecks: no check line is listed twice',
  );
  return { problems, astro: astroLine(state, updatesCheck), updates: { check: updatesCheck, small, major }, security: { check: securityCheck, count, direct } };
}

export function healthSummary(checks: HealthChecks): HealthSummary {
  const problems = checks.problems.filter((row) => healthTone(row) === 'problem').length + (checks.astro.kind === 'missing' ? 1 : 0);
  const astroNewer = checks.astro.kind === 'installed' && checks.astro.newer !== undefined ? 1 : 0;
  const updates = checks.updates.small + checks.updates.major + astroNewer;
  const security = checks.security.count;
  const tone: SummaryTone = security > 0 || problems > 0 ? 'problem' : updates > 0 ? 'update' : 'calm';
  const allChecked = checks.updates.check.kind === 'done' && checks.security.check.kind === 'done';
  assert(updates >= 0, 'healthSummary: a count is never negative');
  assert(tone !== 'calm' || security + problems + updates === 0, 'healthSummary: calm means nothing counted');
  return { tone, security, problems, updates, allChecked };
}
