// What a row's actions do to an import, as small functions the three import sections share: write an operation
// (a refusal becomes a toast), rename, delete with consent, move, and the switches and adds whose new path is
// written in the style the page already uses.
import type { ManagerOperation, ImportRef } from '../../../../shared/engine/frontmatterManager/managerEdit';
import type { FrontmatterInventory, ManagedImport } from '../../../../shared/engine/frontmatterManager/managerTypes';
import { pageStyle, specFor, styleOf } from '../../../../shared/engine/frontmatterManager/importSpec';
import { reportActionToast } from '../../../ui/errorNotices';
import type { Translator } from '../../../lib/i18n/localeContext';
import { askDelete } from './deleteConsent';
import type { FrontmatterManagerHost } from './managerHost';
import { managerProblemText } from './managerProblems';
import { usageCount, usagesOf } from './rowUsage';

export interface Acting {
  readonly host: FrontmatterManagerHost;
  readonly inventory: FrontmatterInventory;
  readonly translate: Translator;
}

/** Writes `operation`; a refusal is said in a toast. True when it was sent. */
export function applyOperation(acting: Acting, operation: ManagerOperation): boolean {
  const apply = acting.host.apply;
  if (apply === undefined) {
    return false;
  }
  const problem = apply(operation);
  if (problem === undefined) {
    return true;
  }
  const text = managerProblemText(problem, acting.translate);
  if (text !== undefined) {
    reportActionToast(text, 'error', []);
  }
  return false;
}

export function refOf(entry: ManagedImport): ImportRef {
  return { order: entry.order, spec: entry.spec };
}

/** Asks, then deletes the import, with its uses when the person chose that. */
export async function deleteImport(acting: Acting, entry: ManagedImport): Promise<void> {
  const names = entry.bindings.map((binding) => binding.local);
  const choice = await askDelete({
    name: names[0] ?? entry.spec,
    count: usageCount(acting.inventory, names),
    usages: usagesOf(acting.inventory, names),
    instances: entry.group === 'component',
    translate: acting.translate,
  });
  if (choice !== 'cancel') {
    applyOperation(acting, { kind: 'remove-import', entry: refOf(entry), withUses: choice === 'with-uses' });
  }
}

/** A drop at gap `target` (0…count, measured before the row is taken out) of row `source` among `rows`. */
export function moveImportRow(acting: Acting, rows: readonly ManagedImport[], move: { readonly source: number; readonly target: number }): void {
  const { source, target } = move;
  const moving = rows[source];
  if (moving === undefined || target === source || target === source + 1) {
    return;
  }
  const beside = target > source ? rows[target - 1] : rows[target];
  if (beside !== undefined) {
    applyOperation(acting, { kind: 'move-import', from: refOf(moving), to: refOf(beside) });
  }
}

/** The specifier for a picked project file, written as `entry` writes its own (or as the page's imports do). */
export async function specInStyle(acting: Acting, picked: string, entry: ManagedImport | undefined): Promise<string | undefined> {
  const page = acting.host.pagePath;
  if (page === undefined) {
    return undefined;
  }
  if (entry !== undefined) {
    const resolved = acting.host.resolve === undefined ? undefined : await acting.host.resolve(entry.spec);
    const style = styleOf(entry.spec, resolved);
    if (style !== undefined) {
      return specFor(picked, page, style);
    }
  }
  return specFor(picked, page, pageStyle(acting.inventory.imports.map((existing) => existing.spec)));
}

/** Whether a picked file can be imported at all: only a file under src/ is built with the page. */
export function importable(acting: Acting, picked: string): boolean {
  if (picked.startsWith('src/')) {
    return true;
  }
  reportActionToast(acting.translate('frontmatter.notSource'), 'error', []);
  return false;
}
