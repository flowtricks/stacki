// The places a font is used, grouped by file for "Used in N places": each file once, as one row with the kinds of
// use it holds ("Loaded here", "Style"), the files whose `<Font>` tag loads the font before the styles that use it.
// A row names the file alone; the shortest folder that tells two rows apart is added only when their names are the
// same. Line numbers are not shown: the first one is kept so a click opens the file there. Pure and bounded, so the
// card and its tests share one rule and a site with thousands of uses still draws a short list.
import { assert } from '../../../../shared/core/assert';
import { FONT_LIMITS } from '../../../../shared/properties/fonts/fontLimits';
import { FONT_USE_KINDS, type FontUse, type FontUseKind } from '../../../../shared/properties/fonts/fontsContract';

/**
 * How "Used in N places" grows as it is scrolled (growingSlice.ts): files drawn first and appended per step. There is
 * no display cap on the person's uses (AGENTS.md rule 11): the bound is the one the reply parser already enforces on
 * the uses it accepts (FONT_LIMITS.usesMax), so every file the host described can be reached by scrolling.
 */
export const USAGE_SLICE = { batch: 12, rowsMax: FONT_LIMITS.usesMax } as const satisfies { readonly batch: number; readonly rowsMax: number };

/** Folders read from a path's end for a hint; deeper paths are told apart by the tooltip's full path. */
const HINT_DEPTH_MAX = 32;

/** What a file is to the site, for its icon: an Astro page, layout or component, else any file by its type. */
export type UsageFileRole = 'page' | 'layout' | 'component' | 'file';

export interface UsageGroup {
  readonly file: string;
  /** The file's own name, the row's first column. */
  readonly name: string;
  /** The shortest folder path that tells this row from another of the same name; undefined when the name is unique. */
  readonly hint: string | undefined;
  readonly role: UsageFileRole;
  /** The kinds of use in this file, each once, tags first. */
  readonly kinds: readonly FontUseKind[];
  /** The first line that uses the font: where a click opens the file. Never shown. */
  readonly line: number;
}

const TEMPLATE = /\.(astro|mdx?)$/i;

/** A file's role by the folder Astro gives it a meaning in: `pages/`, `layouts/`, `components/`. */
export function usageFileRole(file: string): UsageFileRole {
  if (!TEMPLATE.test(file)) {
    return 'file';
  }
  if (/(^|\/)pages\//.test(file)) {
    return 'page';
  }
  if (/(^|\/)layouts\//.test(file)) {
    return 'layout';
  }
  return file.toLowerCase().endsWith('.astro') ? 'component' : 'file';
}

function nameOf(file: string): string {
  return file.slice(file.lastIndexOf('/') + 1);
}

/** The last `depth` folders of a path, joined: `blog/card` for `src/components/blog/card/Card.astro` at depth 2. */
function foldersAt(file: string, depth: number): string {
  const folders = file.split('/').slice(0, -1);
  return folders.slice(Math.max(0, folders.length - depth)).join('/');
}

/** For files that share one name: the fewest trailing folders that make each one's hint unique among them. */
function hintsFor(files: readonly string[]): ReadonlyMap<string, string> {
  assert(files.length > 1, 'Hints are only for names that collide');
  const hints = new Map<string, string>();
  for (let depth = 1; depth <= HINT_DEPTH_MAX && hints.size < files.length; depth += 1) {
    const counts = new Map<string, number>();
    for (const file of files) {
      const hint = foldersAt(file, depth);
      counts.set(hint, (counts.get(hint) ?? 0) + 1);
    }
    for (const file of files) {
      const hint = foldersAt(file, depth);
      if (!hints.has(file) && counts.get(hint) === 1) {
        hints.set(file, hint);
      }
    }
  }
  return hints;
}

export function usageGroups(uses: readonly FontUse[]): readonly UsageGroup[] {
  assert(uses.length <= FONT_LIMITS.usesMax, 'Uses are bounded by the reply parser');
  const byFile = new Map<string, { kinds: Set<FontUseKind>; line: number }>();
  for (const use of uses) {
    const found = byFile.get(use.file);
    if (found === undefined) {
      byFile.set(use.file, { kinds: new Set([use.kind]), line: use.line });
    } else {
      found.kinds.add(use.kind);
      found.line = Math.min(found.line, use.line);
    }
  }
  const byName = new Map<string, string[]>();
  for (const file of byFile.keys()) {
    const name = nameOf(file).toLowerCase();
    byName.set(name, [...(byName.get(name) ?? []), file]);
  }
  const hints = new Map<string, string>();
  for (const files of byName.values()) {
    if (files.length > 1) {
      for (const [file, hint] of hintsFor(files)) {
        // A file at the project's root has no folder to show; the other rows' hints tell it apart.
        if (hint.length > 0) {
          hints.set(file, hint);
        }
      }
    }
  }
  const groups: UsageGroup[] = [...byFile.entries()].map(([file, found]) => ({
    file,
    name: nameOf(file),
    hint: hints.get(file),
    role: usageFileRole(file),
    kinds: FONT_USE_KINDS.filter((kind) => found.kinds.has(kind)),
    line: found.line,
  }));
  const loads = (group: UsageGroup): number => (group.kinds.includes('tag') ? 0 : 1);
  const sorted = groups.sort((first, second) => loads(first) - loads(second) || first.name.localeCompare(second.name) || first.file.localeCompare(second.file));
  assert(sorted.length <= uses.length, 'Grouping never adds a file');
  assert(
    sorted.every((group) => group.kinds.length > 0),
    'Every row has a kind of use',
  );
  return sorted;
}
