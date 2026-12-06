// Going to a lint finding, through the panel's own reveal (the one the built-in rows use). In a page or component the
// line becomes the element whose source holds it, read from the tree the last audit parsed and the file's text as it
// is on disk; when no element holds it (the frontmatter, a script) the file opens with nothing selected. Any other
// file opens as code at the line. A Lighthouse finding opens the page it measured.
import type { LintFinding } from '../../../../shared/properties/lintAudits/lintAuditsTypes';
import { readText } from '../../../ipc/bridge';
import { auditState } from '../auditStore';
import type { AuditCodeTarget } from '../tokenActions';
import { isMarkupFile, offsetOfLine, routeOfPage, trailAtOffset } from './lintPlaces';

export interface LintGoDeps {
  readonly projectPath: string;
  readonly onReveal: (file: string, path: readonly number[] | undefined, prop: string | undefined, code?: AuditCodeTarget) => void;
  /** The project's static pages: their routes and files. */
  readonly pages: () => readonly { readonly route: string; readonly file: string }[];
}

export async function goToLintFinding(finding: LintFinding, deps: LintGoDeps): Promise<void> {
  const file = finding.file;
  if (file === undefined) {
    const page = finding.page;
    const pages = deps.pages();
    const route =
      page === undefined
        ? undefined
        : routeOfPage(
            page,
            pages.map((entry) => entry.route),
          );
    const target = pages.find((entry) => entry.route === route);
    if (target !== undefined) {
      deps.onReveal(target.file, undefined, undefined);
    }
    return;
  }
  const line = finding.line ?? 1;
  if (!isMarkupFile(file)) {
    deps.onReveal(file, undefined, undefined, { tag: 'file', line });
    return;
  }
  deps.onReveal(file, await trailOf(deps.projectPath, file, line), undefined);
}

/** The element at `line` in a page or component the last audit read; undefined when it did not read it or none holds the line. */
async function trailOf(projectPath: string, file: string, line: number): Promise<readonly number[] | undefined> {
  const nodes = auditState().report?.trees.get(file);
  if (nodes === undefined) {
    return undefined;
  }
  let source: string;
  try {
    source = await readText(projectPath, file);
  } catch {
    return undefined; // Gone since the run: the file opens, nothing is selected.
  }
  return trailAtOffset(nodes, offsetOfLine(source, line));
}
