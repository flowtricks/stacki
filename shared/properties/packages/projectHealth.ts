// "Project health", the top of the Packages screen (owner's addendum, 2026-12-01): one calm line when all is fine,
// and short rows for what needs a look. Worked out from the facts the host reports, so Desktop and Studio say the
// same thing and the matrix is tested in one place. Order: security warnings, then what stops the site running
// (Node.js, Astro, the package manager), then optional updates; quiet offers to check last. Nothing is ever called
// fine that was not checked (plan 4.1): without an update check the calm line says nothing needs attention, not
// that everything is up to date.
import type { PackageManager } from '../packageManager';
import type { PackagesState } from './packagesContract';
import { lowestOf, parseRange, parseVersion, formatVersion, satisfies, updateKindOf } from './semver';

export type HealthRow =
  | { readonly kind: 'security'; readonly count: number; readonly direct: number; readonly severe: number }
  | { readonly kind: 'security-failed' }
  | { readonly kind: 'node-missing' }
  | { readonly kind: 'node-old'; readonly installed: string; readonly needs: string; readonly lowest: string | undefined }
  | { readonly kind: 'astro-missing' }
  | { readonly kind: 'manager-missing'; readonly manager: PackageManager }
  | { readonly kind: 'manager-old'; readonly manager: PackageManager; readonly installed: string }
  | { readonly kind: 'manager-conflict'; readonly manager: PackageManager; readonly conflicts: readonly PackageManager[] }
  | { readonly kind: 'manager-no-lockfile'; readonly manager: PackageManager }
  | { readonly kind: 'manager-not-installed'; readonly manager: PackageManager }
  | { readonly kind: 'cloudflare-config'; readonly file: string; readonly cfVersion: string }
  | { readonly kind: 'package-warnings'; readonly count: number }
  | { readonly kind: 'astro-update'; readonly installed: string; readonly latest: string; readonly major: boolean }
  | { readonly kind: 'updates'; readonly small: number; readonly major: number }
  | { readonly kind: 'updates-failed' }
  | { readonly kind: 'changes-other-manager'; readonly manager: PackageManager }
  | { readonly kind: 'updates-unchecked' }
  | { readonly kind: 'security-unchecked' };

/** How a row is drawn: a problem (warning tint), an optional update, or a quiet offer. */
export type HealthTone = 'problem' | 'update' | 'offer';

export interface ProjectHealth {
  /** The one calm line, when no row is a problem or an update; undefined when something needs a look. */
  readonly calm: 'up-to-date' | 'nothing-found' | undefined;
  readonly rows: readonly HealthRow[];
}

export function healthTone(row: HealthRow): HealthTone {
  switch (row.kind) {
    case 'security':
    case 'security-failed':
    case 'node-missing':
    case 'node-old':
    case 'astro-missing':
    case 'manager-missing':
    case 'manager-old':
    case 'manager-conflict':
    case 'manager-no-lockfile':
    case 'manager-not-installed':
    case 'cloudflare-config':
    case 'package-warnings':
    case 'updates-failed':
      return 'problem';
    case 'astro-update':
    case 'updates':
      return 'update';
    case 'changes-other-manager':
    case 'updates-unchecked':
    case 'security-unchecked':
      return 'offer';
    default: {
      const exhaustive: never = row;
      return exhaustive;
    }
  }
}

function nodeRow(state: PackagesState): HealthRow | undefined {
  const { installed, astroNeeds } = state.node;
  if (installed === undefined) {
    return { kind: 'node-missing' };
  }
  if (astroNeeds === undefined) {
    return undefined;
  }
  const version = parseVersion(installed);
  const range = parseRange(astroNeeds);
  if (version === undefined || range === undefined || satisfies(version, range)) {
    return undefined;
  }
  const lowest = lowestOf(range);
  return { kind: 'node-old', installed, needs: astroNeeds, lowest: lowest === undefined ? undefined : formatVersion(lowest) };
}

function managerRows(state: PackagesState): readonly HealthRow[] {
  const facts = state.manager;
  const rows: HealthRow[] = [];
  if (facts.toolVersion === undefined) {
    rows.push({ kind: 'manager-missing', manager: facts.manager });
  } else if (state.block === 'tool-old') {
    rows.push({ kind: 'manager-old', manager: facts.manager, installed: facts.toolVersion });
  }
  if (facts.conflicts.length > 0) {
    rows.push({ kind: 'manager-conflict', manager: facts.manager, conflicts: facts.conflicts });
  } else if (facts.lockfile === undefined && state.manifest === 'read') {
    rows.push({ kind: 'manager-no-lockfile', manager: facts.manager });
  }
  if (!facts.installed && state.manifest === 'read') {
    rows.push({ kind: 'manager-not-installed', manager: facts.manager });
  }
  return rows;
}

function securityRows(state: PackagesState): readonly HealthRow[] {
  const online = state.online;
  if (online.security !== 'allowed') {
    return [];
  }
  if (online.securityFailed) {
    return [{ kind: 'security-failed' }];
  }
  const count = online.advisories.length + online.advisoriesMore;
  if (count === 0) {
    return [];
  }
  const direct = online.advisories.filter((advisory) => advisory.direct).length;
  const severe = online.advisories.filter((advisory) => advisory.severity === 'high' || advisory.severity === 'critical').length;
  return [{ kind: 'security', count, direct, severe }];
}

function updateRows(state: PackagesState): readonly HealthRow[] {
  if (state.online.updates !== 'allowed' || state.online.updatesCheckedAt === undefined) {
    return [];
  }
  if (state.online.updatesFailed) {
    return [{ kind: 'updates-failed' }];
  }
  const rows: HealthRow[] = [];
  const { installed, latest } = state.astro;
  if (installed !== undefined && latest !== undefined) {
    const kind = updateKindOf(installed, latest);
    if (kind === 'small' || kind === 'major') {
      rows.push({ kind: 'astro-update', installed, latest, major: kind === 'major' });
    }
  }
  let small = 0;
  let major = 0;
  for (const row of state.packages) {
    if (row.name !== 'astro' && row.latest.kind === 'checked') {
      if (row.latest.update === 'small') {
        small += 1;
      } else if (row.latest.update === 'major') {
        major += 1;
      }
    }
  }
  if (small + major > 0) {
    rows.push({ kind: 'updates', small, major });
  }
  return rows;
}

function offerRows(state: PackagesState): readonly HealthRow[] {
  const rows: HealthRow[] = [];
  if (state.block === 'other-manager') {
    rows.push({ kind: 'changes-other-manager', manager: state.manager.manager });
  }
  if (state.online.updates !== 'allowed' || state.online.updatesCheckedAt === undefined) {
    rows.push({ kind: 'updates-unchecked' });
  }
  if (state.online.security !== 'allowed') {
    rows.push({ kind: 'security-unchecked' });
  }
  return rows;
}

export function projectHealth(state: PackagesState): ProjectHealth {
  const node = nodeRow(state);
  const warnings = state.packages.filter((row) => row.warnings.some((warning) => warning.kind !== 'not-installed')).length;
  const astroMissing = state.manifest === 'read' && state.astro.installed === undefined && state.manager.installed;
  const rows: HealthRow[] = [
    ...securityRows(state),
    ...(node === undefined ? [] : [node]),
    ...(astroMissing ? [{ kind: 'astro-missing' } as const] : []),
    ...managerRows(state),
    ...(state.cloudflare === undefined
      ? []
      : [{ kind: 'cloudflare-config', file: state.cloudflare.wranglerFile, cfVersion: state.cloudflare.cfVersion } as const]),
    ...(warnings > 0 ? [{ kind: 'package-warnings', count: warnings } as const] : []),
    ...updateRows(state),
    ...offerRows(state),
  ];
  const attention = rows.some((row) => healthTone(row) !== 'offer');
  if (attention) {
    return { calm: undefined, rows };
  }
  const checked = state.online.updates === 'allowed' && state.online.updatesCheckedAt !== undefined;
  return { calm: checked ? 'up-to-date' : 'nothing-found', rows };
}
