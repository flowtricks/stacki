// The check every Frontmatter manager edit passes before a byte is sent: the fences are where they were, the
// frontmatter still parses, and no name the page still reads lost what declared it. A plan that fails any of these
// is a bug in the plan or a page this reader cannot follow; either way nothing is written and a toast says why.
//
// The template is not parsed again here: the manager only ever renames an identifier, removes a whole node or a
// whole attribute in it, which keeps its markup balanced, and the main process parses the file it writes. What the
// guard does check is every read of a file-level name: each read the edit leaves in place must still have its
// declaration, and each read the edit rewrote must name something declared.
import { assert } from '../../core/assert';
import { readModuleScope } from '../jsScope';
import { readFile, type FileCode } from '../variableRename';
import { frontmatterSpan, maskedFile } from './readInventory';
import { maskImportAttributes } from './importAttributes';
import { appliedChanges } from './textChanges';
import type { ManagerProblem, TextChange } from './managerTypes';

export type GuardResult = { readonly ok: true; readonly text: string } | { readonly ok: false; readonly problem: ManagerProblem };

/** The file `changes` make, or why they must not be written. */
export function guardedText(file: FileCode, changes: readonly TextChange[]): GuardResult {
  if (changes.length === 0) {
    return { ok: false, problem: { code: 'no-change' } };
  }
  const span = frontmatterSpan(file);
  assert(span !== undefined, 'The manager edits only a page that has frontmatter');
  const text = appliedChanges(file.source, changes);
  // Where the closing fence lands: every change before it moves it by what it adds or takes.
  const shift = changes.filter((change) => change.to <= span.to).reduce((total, change) => total + change.text.length - (change.to - change.from), 0);
  assert(
    changes.every((change) => change.to <= span.to || change.from >= span.to),
    'No change crosses the closing fence',
  );
  const close = span.to + shift;
  if (text.slice(0, span.from) !== file.source.slice(0, span.from) || text.slice(close, close + 3) !== '---') {
    return { ok: false, problem: { code: 'guard-fence' } };
  }
  const before = readModuleScope(maskImportAttributes(file.source.slice(span.from, span.to)).text);
  const after = readModuleScope(maskImportAttributes(text.slice(span.from, close)).text);
  if (before.valid && !after.valid) {
    return { ok: false, problem: { code: 'guard-frontmatter' } };
  }
  const dangling = danglingName(file, { changes, declared: after.root.names, declaredBefore: before.root.names, text });
  return dangling === undefined ? { ok: true, text } : { ok: false, problem: { code: 'guard-dangling', name: dangling } };
}

interface DanglingCheck {
  readonly changes: readonly TextChange[];
  readonly declared: ReadonlySet<string>;
  readonly declaredBefore: ReadonlySet<string>;
  readonly text: string;
}

// A read of a file-level name the edit left alone, or one it rewrote to another name, with nothing declaring it now.
function danglingName(file: FileCode, check: DanglingCheck): string | undefined {
  const read = readFile(maskedFile(file));
  const touched = (from: number, to: number): TextChange | undefined => check.changes.find((change) => change.from < to && from < change.to);
  const needed = new Set<string>();
  for (const use of read.uses) {
    if (!check.declaredBefore.has(use.name)) {
      continue; // A global or a name the template binds itself: not the frontmatter's to lose.
    }
    const change = touched(use.from, use.to);
    if (change === undefined) {
      needed.add(use.name);
    } else if (/^[\p{ID_Start}$_][\p{ID_Continue}$]*$/u.test(change.text) && change.from === use.from && change.to === use.to) {
      needed.add(change.text); // A rename: the new name must be declared.
    }
  }
  for (const site of read.tagSites) {
    if (check.declaredBefore.has(site.name)) {
      const change = touched(site.from, site.to);
      if (change === undefined) {
        needed.add(site.name);
      } else if (change.from === site.from && change.to === site.to) {
        needed.add(change.text);
      }
    }
  }
  for (const name of read.codeTags) {
    if (check.declaredBefore.has(name) && check.text.includes(`<${name}`)) {
      needed.add(name);
    }
  }
  return [...needed].find((name) => !check.declared.has(name));
}
