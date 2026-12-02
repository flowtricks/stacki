// The page-wipe guard: whether a write would leave a page (an .astro, .md or .mdx file) all but
// empty. Pure and bounded; main's pre-flight gate (electron/documents/documentPreflight.ts) is its
// one caller, which makes it the check every write of a page passes, whoever wrote it.
//
// Why: in preview build 26 a whole home page was replaced by its frontmatter fence and one import.
// The bytes were exactly what deleting the page's only top-level node gives (the `<Layout>` that
// wraps everything) once the delete's cleanup drops the imports and declarations nothing reads any
// more (src/app/model/pageQueries.ts, prunedAfterRemoval). One stray Delete with the root selected
// did that with no question asked, and every later step (preview restart, hard refresh) only
// showed the empty file. No gesture of the editor has a reason to leave a sizeable page with no
// markup at all, so such a write is refused here, at the one place every writer passes through,
// instead of in each gesture that could produce it.
//
// What counts: a file of at least `linesMin` non-blank lines whose write would leave its template
// (everything after the frontmatter fence) blank, or leave `linesLeftMax` non-blank lines or fewer.
// Smaller files are left alone: emptying a three-line page is an ordinary edit. `shrinks` is the
// weaker signal the gate keeps a recovery copy for: a write that removes at least half of a
// sizeable page's non-blank lines and is allowed through (undo, typed code, a large delete).
import { assert } from '../core/assert';
import { LIMITS } from '../core/limits';

export const PAGE_WIPE_LIMITS = {
  /** Non-blank lines a page must have before a write to it is read as a possible wipe. */
  linesMin: 12,
  /** A write that leaves this many non-blank lines or fewer, of a page of `linesMin` or more, is a wipe. */
  linesLeftMax: 3,
  /** A write that keeps fewer than this share of the non-blank lines, in percent, shrinks the page. */
  shrinkKeptPercentMax: 50,
} as const satisfies Record<string, number>;

export type PageWipeCause = 'body-emptied' | 'lines-lost';

export type PageWipe =
  /** Not a page, too small to guard, or the write keeps the page. */
  | { readonly tag: 'kept' }
  /** Allowed, but it removes most of the page: worth a recovery copy. */
  | { readonly tag: 'shrinks'; readonly linesBefore: number; readonly linesAfter: number }
  /** The write would leave the page all but empty. */
  | { readonly tag: 'wiped'; readonly cause: PageWipeCause; readonly linesBefore: number; readonly linesAfter: number };

const PAGE_FILE_RE = /\.(astro|md|mdx)$/i;

/** Whether `path` names a file the guard reads: a page, layout or component in Astro's own formats. */
export function isGuardedPage(path: string): boolean {
  return PAGE_FILE_RE.test(path);
}

/** What writing `after` over `before` does to the page at `path`. */
export function pageWipeOf(path: string, before: string, after: string): PageWipe {
  assert(path.length > 0, 'pageWipeOf: a write names its file');
  if (!isGuardedPage(path)) {
    return { tag: 'kept' };
  }
  // Past the source bound the actor refuses the write itself (documentActor.ts, candidateOf); the
  // guard does not read what no write may hold.
  if (before.length > LIMITS.sourceBytesMax) {
    return { tag: 'kept' };
  }
  if (after.length > LIMITS.sourceBytesMax) {
    return { tag: 'kept' };
  }
  const linesBefore = nonBlankLines(before);
  if (linesBefore < PAGE_WIPE_LIMITS.linesMin) {
    return { tag: 'kept' };
  }
  const linesAfter = nonBlankLines(after);
  if (hasBody(before)) {
    if (!hasBody(after)) {
      return { tag: 'wiped', cause: 'body-emptied', linesBefore, linesAfter };
    }
  }
  if (linesAfter <= PAGE_WIPE_LIMITS.linesLeftMax) {
    return { tag: 'wiped', cause: 'lines-lost', linesBefore, linesAfter };
  }
  const keptPercent = Math.floor((linesAfter * 100) / linesBefore);
  if (keptPercent < PAGE_WIPE_LIMITS.shrinkKeptPercentMax) {
    return { tag: 'shrinks', linesBefore, linesAfter };
  }
  return { tag: 'kept' };
}

/** The lines of `text` that hold anything but white space. */
export function nonBlankLines(text: string): number {
  let count = 0;
  for (const line of text.split('\n')) {
    if (line.trim() !== '') {
      count += 1;
    }
  }
  assert(count <= text.length, 'nonBlankLines: a line holds at least one character');
  return count;
}

/** The template: everything after the frontmatter fence, or the whole text when there is none. */
export function templateOf(text: string): string {
  const unmarked = text.startsWith('﻿') ? text.slice(1) : text;
  const opening = /^---[ \t]*\r?\n/.exec(unmarked);
  if (opening === null) {
    return unmarked;
  }
  // The closing fence is the first line that is only `---`: Astro's own rule. A fence that never
  // closes leaves no template the guard can name, which reads as empty only if the text is.
  const closing = /^---[ \t]*$/m.exec(unmarked.slice(opening[0].length));
  if (closing === null) {
    return '';
  }
  const start = opening[0].length + closing.index + closing[0].length;
  assert(start <= unmarked.length, 'templateOf: the template starts inside the text');
  return unmarked.slice(start);
}

// Whether the template holds anything but white space.
function hasBody(text: string): boolean {
  return templateOf(text).trim() !== '';
}
