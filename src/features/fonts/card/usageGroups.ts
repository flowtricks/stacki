// The places a font is used, grouped by file for "Where it is used": each file once, its lines in order, the
// `<Font>` tags that load the font before the styles that use it. Pure and bounded, so the card and its tests
// share one rule and a site with thousands of uses still draws a short list.
import { assert } from '../../../../shared/core/assert';
import { FONT_LIMITS } from '../../../../shared/properties/fonts/fontLimits';
import type { FontUse, FontUseKind } from '../../../../shared/properties/fonts/fontsContract';

/** Files listed before "Show more", and how many more each press shows. */
export const USAGE_FILES_PAGE = 8;

export interface UsageLine {
  readonly kind: FontUseKind;
  readonly line: number;
}

export interface UsageGroup {
  readonly file: string;
  readonly lines: readonly UsageLine[];
}

export function usageGroups(uses: readonly FontUse[]): readonly UsageGroup[] {
  assert(uses.length <= FONT_LIMITS.usesMax, 'Uses are bounded by the reply parser');
  const byFile = new Map<string, UsageLine[]>();
  for (const use of uses) {
    const lines = byFile.get(use.file) ?? [];
    if (!lines.some((each) => each.line === use.line && each.kind === use.kind)) {
      lines.push({ kind: use.kind, line: use.line });
    }
    byFile.set(use.file, lines);
  }
  const groups = [...byFile.entries()].map(([file, lines]) => ({ file, lines: [...lines].sort((first, second) => first.line - second.line) }));
  const loads = (group: UsageGroup): number => (group.lines.some((line) => line.kind === 'tag') ? 0 : 1);
  const sorted = groups.sort((first, second) => loads(first) - loads(second) || first.file.localeCompare(second.file));
  assert(sorted.reduce((sum, group) => sum + group.lines.length, 0) <= uses.length, 'Grouping never adds a use');
  return sorted;
}
