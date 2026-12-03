// What "Update all" offers, and the change a person's ticks make (docs/packages-panel.md). Small updates (a minor or
// patch version: 3.12 to 3.13) are ticked by default; major ones (3 to 4) are listed apart and never ticked for you,
// because they may change how the site works. Ticking only small updates runs at once, with Undo in the toast; a
// tick on any major update opens the full "Review changes" first. Pure.
import { assert } from '../../../shared/core/assert';
import type { PackageChange, PackageRow } from '../../../shared/properties/packages/packagesContract';
import { PACKAGES_LIMITS } from '../../../shared/properties/packages/packagesLimits';

export interface UpdateCandidate {
  readonly name: string;
  readonly from: string;
  readonly to: string;
  readonly kind: 'small' | 'major';
}

function byName(left: UpdateCandidate, right: UpdateCandidate): number {
  return left.name < right.name ? -1 : left.name > right.name ? 1 : 0;
}

/** Every installed public package with a newer version, small updates first, each kind by name. */
export function updateCandidates(rows: readonly PackageRow[]): readonly UpdateCandidate[] {
  const candidates: UpdateCandidate[] = [];
  for (const row of rows) {
    if (row.latest.kind !== 'checked' || row.installed === undefined || row.source !== 'registry') {
      continue;
    }
    const kind = row.latest.update;
    if (kind === 'small' || kind === 'major') {
      candidates.push({ name: row.name, from: row.installed, to: row.latest.version, kind });
    }
  }
  const small = candidates.filter((candidate) => candidate.kind === 'small').sort(byName);
  const major = candidates.filter((candidate) => candidate.kind === 'major').sort(byName);
  assert(small.length + major.length === candidates.length, 'updateCandidates: every update is small or major');
  return [...small, ...major];
}

/** The ticks "Update all" opens with: every small update. */
export function defaultPicks(candidates: readonly UpdateCandidate[]): ReadonlySet<string> {
  const picks = candidates.filter((candidate) => candidate.kind === 'small');
  assert(
    picks.every((pick) => pick.kind === 'small'),
    'defaultPicks: a major update is never ticked for you',
  );
  return new Set(picks.map((pick) => pick.name));
}

/** True when a tick on a major update means the full review comes first. */
export function picksNeedReview(candidates: readonly UpdateCandidate[], picks: ReadonlySet<string>): boolean {
  return candidates.some((candidate) => candidate.kind === 'major' && picks.has(candidate.name));
}

/** The change the ticks make: one update, "Update all" for two or more, nothing for none. */
export function changeOfPicks(candidates: readonly UpdateCandidate[], picks: ReadonlySet<string>): PackageChange | undefined {
  const chosen = candidates.filter((candidate) => picks.has(candidate.name));
  assert(chosen.length <= PACKAGES_LIMITS.updateNamesMax, 'changeOfPicks: the ticks stay within one change');
  const [first] = chosen;
  if (first === undefined) {
    return undefined;
  }
  if (chosen.length === 1) {
    return { kind: 'update', name: first.name, version: first.to };
  }
  return { kind: 'update-many', updates: chosen.map((candidate) => ({ name: candidate.name, version: candidate.to })) };
}
