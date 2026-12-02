// The Navigator's Code row: the code a loop's callback runs before the markup it
// returns (shared/page/templateCode.ts reads it). The row is the loop's first
// child row, and selecting it is selecting that code, as the Frontmatter row
// selects the page's: it has an id of its own, made from its loop's, which no
// page node can have (a node id never holds `#`, shared/core/brand.ts). Nothing
// structural acts on it (selectionStructure.ts), the Code panel shows its range,
// and the Settings tab shows it as code.
//
// Only a loop gets the row. An expression (`{(() => { … })()}`) is code as a
// whole, and its own row says so (navigatorLabel.tsx).

import { assert } from '../../shared/core/assert';
import { LIMITS } from '../../shared/core/limits';
import { TEMPLATE_CODE_LIMITS, readTemplateCode, type TemplateCode, type TemplateCodeName } from '../../shared/page/templateCode';
import type { EditorNode } from './pageView';

const CODE_ROW_SUFFIX = '#code';

/** The id the Code row of loop `ownerId` is selected by. */
export function templateCodeRowId(ownerId: string): string {
  assert(ownerId.length > 0, 'templateCodeRowId: a Code row belongs to a loop');
  assert(!ownerId.includes('#'), 'templateCodeRowId: a node id never holds #');
  return ownerId + CODE_ROW_SUFFIX;
}

/** The loop whose Code row `id` is, or undefined when `id` is not a Code row's. */
export function templateCodeOwnerOf(id: string | undefined): string | undefined {
  if (id === undefined || !id.endsWith(CODE_ROW_SUFFIX)) {
    return undefined;
  }
  const owner = id.slice(0, -CODE_ROW_SUFFIX.length);
  return owner.length > 0 ? owner : undefined;
}

/** The code before a loop's markup, or undefined for a node that is no loop or a loop without any. */
export function templateCodeOf(node: EditorNode): TemplateCode | undefined {
  if (node.kind !== 'map') {
    return undefined;
  }
  // A loop written as markup has neither: nothing to read, which keeps plain loops free.
  if (node.body === undefined && node.bodyParts === undefined) {
    return undefined;
  }
  if (node.source !== undefined) {
    return readTemplateCode(node.source, 'loop');
  }
  // A loop made in this session, not yet read back from the file: its declarations are what it holds.
  if (node.body === undefined || node.body.length === 0) {
    return undefined;
  }
  const code = readTemplateCode(`{_.map(() => {\n${node.body.join('\n')}\nreturn <i />;\n})}`, 'loop');
  return code === undefined ? undefined : { ...code, from: -1, to: -1 };
}

/** The names a loop's code declares before its markup, for loopVarsAt; none for any other node. */
export function templateCodeNames(node: EditorNode): readonly string[] {
  return templateCodeOf(node)?.names.map((entry) => entry.name) ?? [];
}

/** The Code row a selection names: its loop, the code, and where the code is in the file when that is known. */
export interface TemplateCodeSelection {
  readonly ownerId: string;
  readonly code: TemplateCode;
  /** Where the code is in the file the loop was read from; undefined until the loop is read back. */
  readonly range: { readonly from: number; readonly to: number } | undefined;
}

/** What the selection is when it is a Code row: undefined for any other selection, or a row whose code is gone. */
export function templateCodeSelectionOf(nodes: readonly EditorNode[], selectedId: string | undefined): TemplateCodeSelection | undefined {
  const ownerId = templateCodeOwnerOf(selectedId);
  if (ownerId === undefined) {
    return undefined;
  }
  const owner = findNode(nodes, ownerId);
  const code = owner === undefined ? undefined : templateCodeOf(owner);
  if (owner === undefined || code === undefined) {
    return undefined;
  }
  const start = owner.start;
  const range = start === undefined || code.from < 0 ? undefined : { from: start + code.from, to: start + code.to };
  assert(range === undefined || range.from < range.to, 'templateCodeSelectionOf: the code covers some text');
  return { ownerId, code, range };
}

/** The names the Code rows of the loops around a node declare, outermost loop first. */
export function templateCodeNamesIn(ancestors: readonly EditorNode[]): readonly TemplateCodeName[] {
  assert(ancestors.length <= LIMITS.treeDepthMax + 1, 'templateCodeNamesIn: ancestors are bounded by the tree depth');
  const names: TemplateCodeName[] = [];
  for (const ancestor of ancestors) {
    names.push(...(templateCodeOf(ancestor)?.names ?? []));
  }
  return names;
}

function findNode(nodes: readonly EditorNode[], id: string): EditorNode | undefined {
  const pending = [...nodes];
  for (let index = 0; index < pending.length; index++) {
    assert(index < LIMITS.treeNodesMax, 'templateCodeSelectionOf: node limit exceeded');
    const node = pending[index];
    if (node === undefined) {
      continue;
    }
    if (node.id === id) {
      return node;
    }
    pending.push(...(node.children ?? []));
  }
  return undefined;
}

/** Every name with the type it is written with: `label: string, href`. The Code row's tooltip and the panel. */
export function templateCodeNamesText(names: readonly TemplateCodeName[]): string {
  assert(names.length <= TEMPLATE_CODE_LIMITS.namesMax * (LIMITS.treeDepthMax + 1), 'templateCodeNamesText: names are bounded');
  return names.map((entry) => (entry.type === undefined ? entry.name : `${entry.name}: ${entry.type}`)).join(', ');
}
