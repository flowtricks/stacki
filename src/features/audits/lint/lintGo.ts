// Going to a lint finding, through the panel's own reveal (the one the built-in rows use). In a page or component the
// place becomes the element whose source holds it, in the file as it is on disk (what the tool read). A place in a `<style>` or `<script>` block opens that block's code window at the exact place (the window
// shows the block's own text, so the place is counted there), and one in the frontmatter the frontmatter's window; a
// place nothing holds opens the file with nothing selected. Any other file opens as code at the line and column. A
// Lighthouse finding opens the page that serves the address it measured, and says so when no page in the project does.
import type { LintFinding } from '../../../../shared/properties/lintAudits/lintAuditsTypes';
import { readPage } from '../../../ipc/bridge';
import { absolutePath } from '../auditFixes';
import type { AuditCodeTarget } from '../tokenActions';
import { isMarkupFile, markupPlace, pageOfAddress, type LintPlace, type MarkupPlace, type ProjectPage } from './lintPlaces';

export interface LintGoDeps {
  readonly projectPath: string;
  readonly onReveal: (file: string, path: readonly number[] | undefined, prop: string | undefined, code?: AuditCodeTarget) => void;
  /** Every page of the project, templates (`/blog/[slug]`) included: their routes and files. */
  readonly pages: () => readonly ProjectPage[];
  /** Said when a measured address is served by no page of the project; the page's address is in it. */
  readonly onPageMissing: (page: string) => void;
}

export async function goToLintFinding(finding: LintFinding, deps: LintGoDeps): Promise<void> {
  const file = finding.file;
  if (file === undefined) {
    goToPage(finding.page, deps);
    return;
  }
  const place: LintPlace = { line: finding.line ?? 1, column: finding.column, endLine: finding.endLine, endColumn: finding.endColumn };
  if (!isMarkupFile(file)) {
    deps.onReveal(file, undefined, undefined, fileLines(place));
    return;
  }
  const found = await placeOf(deps.projectPath, file, place);
  switch (found?.tag) {
    case undefined:
      deps.onReveal(file, undefined, undefined);
      return;
    case 'element':
      deps.onReveal(file, found.trail, undefined);
      return;
    case 'block':
      deps.onReveal(file, found.trail, undefined, { tag: 'style-block', path: found.trail, offset: found.offset, end: found.end });
      return;
    case 'frontmatter':
      // Markdown's frontmatter is YAML data with no code window: the file opens.
      deps.onReveal(
        file,
        undefined,
        undefined,
        file.endsWith('.astro')
          ? { tag: 'frontmatter', line: found.line, lineLast: found.lineLast, ...(found.column === undefined ? {} : { column: found.column }) }
          : undefined,
      );
      return;
    default: {
      const exhaustive: never = found;
      return exhaustive;
    }
  }
}

/** A Lighthouse finding's page: the one that serves its address, or a word that none does. */
function goToPage(page: string | undefined, deps: LintGoDeps): void {
  if (page === undefined) {
    return; // A finding about no page (a whole-run assertion) has nowhere to go.
  }
  const target = pageOfAddress(page, deps.pages());
  if (target === undefined) {
    deps.onPageMissing(page);
    return;
  }
  deps.onReveal(target.file, undefined, undefined);
}

function fileLines(place: LintPlace): AuditCodeTarget {
  const lineLast = place.endLine !== undefined && place.endLine > place.line ? place.endLine : undefined;
  return {
    tag: 'file',
    line: Math.max(1, place.line),
    ...(lineLast === undefined ? {} : { lineLast }),
    ...(place.column === undefined ? {} : { column: Math.max(1, place.column) }),
  };
}

/**
 * Where `place` is in a page or component, read from disk now, as the tool read it: the tree and the text it is parsed
 * from are one read, so the place and the trail agree even when the file changed since the last audit, and a file the
 * audit did not read (another page's component under "This page") is found as well. Undefined when the file is gone or
 * the editor cannot read it: the file opens, nothing is selected.
 */
async function placeOf(projectPath: string, file: string, place: LintPlace): Promise<MarkupPlace | undefined> {
  let read: Awaited<ReturnType<typeof readPage>>;
  try {
    read = await readPage(absolutePath(projectPath, file));
  } catch {
    return undefined;
  }
  return read.editable ? markupPlace(read.model.nodes, read.source, place) : undefined;
}
