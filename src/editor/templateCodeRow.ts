// The Navigator's Code row: the code a loop's callback, or a function the template
// calls (`{(() => { const x = …; return <p>{x}</p>; })()}`, a FunctionNode), runs
// before the markup it returns (shared/page/templateCode.ts reads it). The row is
// its owner's first child row, and selecting it is selecting that code, as the
// Frontmatter row selects the page's: it has an id of its own, made from its
// owner's, which no page node can have (a node id never holds `#`,
// shared/core/brand.ts). Nothing structural acts on it (selectionStructure.ts),
// the Code panel shows its range, and the Settings tab shows it as code.
//
// An expression the parser could not model as a function node is code as a whole,
// and its own row says so (navigatorLabel.tsx).

import { assert } from '../../shared/core/assert';
import { LIMITS } from '../../shared/core/limits';
import { TEMPLATE_CODE_LIMITS, readFunctionNames, readTemplateCode, type TemplateCode, type TemplateCodeName } from '../../shared/page/templateCode';
import { followedNode } from './editorTree';
import type { EditorModel, EditorNode } from './pageView';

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

/** The code before a loop's or a function's markup, or undefined for any other node, or one without any. */
export function templateCodeOf(node: EditorNode): TemplateCode | undefined {
  if (node.kind === 'function') {
    return node.source === undefined ? undefined : readTemplateCode(node.source, 'expression');
  }
  if (node.kind !== 'map') {
    return undefined;
  }
  // A loop written as markup has neither: nothing to read, which keeps plain loops free.
  if (node.body === undefined && node.bodyParts === undefined) {
    return undefined;
  }
  if (node.source !== undefined) {
    // An early return the parser read as a condition is that condition's row, not code before the markup.
    const guarded = node.children.some((child) => child.kind === 'cond' && child.guard !== undefined);
    return readTemplateCode(node.source, guarded ? 'guarded-loop' : 'loop');
  }
  // A loop made in this session, not yet read back from the file: its declarations are what it holds.
  if (node.body === undefined || node.body.length === 0) {
    return undefined;
  }
  const code = readTemplateCode(`{_.map(() => {\n${node.body.join('\n')}\nreturn <i />;\n})}`, 'loop');
  return code === undefined ? undefined : { ...code, from: -1, to: -1 };
}

/** What a selected `id` of an older model is in a newer one, or undefined when it is gone (followedNode, editorTree.ts). */
export function followedSelection(before: Pick<EditorModel, 'nodes'>, after: Pick<EditorModel, 'nodes'>, id: string): string | undefined {
  if (id === 'layout' || id === 'frontmatter') {
    return id;
  }
  // A loop's Code row follows its loop, and is kept while the loop still has code before its markup.
  const codeOwner = templateCodeOwnerOf(id);
  if (codeOwner === undefined) {
    return followedNode(before.nodes, after.nodes, id)?.id;
  }
  const owner = followedNode(before.nodes, after.nodes, codeOwner);
  return owner !== undefined && templateCodeOf(owner) !== undefined ? templateCodeRowId(owner.id) : owner?.id;
}

/** Who a Code row's code belongs to, which its tooltip says. */
export type TemplateCodeOwner = 'loop' | 'function';

export function templateCodeOwnerKind(owner: EditorNode): TemplateCodeOwner {
  assert(owner.kind === 'map' || owner.kind === 'function', 'templateCodeOwnerKind: only a loop or a function has a Code row');
  return owner.kind === 'function' ? 'function' : 'loop';
}

/** The tooltip of a Code row: what its code does for the markup after it. */
export function templateCodeTip(
  host: TemplateCodeOwner,
  code: TemplateCode,
): 'structure.code.tip' | 'structure.code.tipAround' | 'structure.code.functionTip' | 'structure.code.functionTipAround' {
  switch (host) {
    case 'loop':
      return code.shape === 'around' ? 'structure.code.tipAround' : 'structure.code.tip';
    case 'function':
      return code.shape === 'around' ? 'structure.code.functionTipAround' : 'structure.code.functionTip';
    default: {
      const exhaustive: never = host;
      return exhaustive;
    }
  }
}

/** The names a loop's code declares before its markup, or a function's parameters and declarations, for loopVarsAt. */
export function templateCodeNames(node: EditorNode): readonly string[] {
  return scopeNamesOf(node).map((entry) => entry.name);
}

// What the markup inside a node can read that the node's own code declares. A function's whole body is in scope
// for every piece of markup it returns, and its parameters too (readFunctionNames); a loop's, the code before its
// markup (its item and index are the Loop item group's).
function scopeNamesOf(node: EditorNode): readonly TemplateCodeName[] {
  if (node.kind === 'function') {
    return node.source === undefined ? [] : readFunctionNames(node.source);
  }
  return templateCodeOf(node)?.names ?? [];
}

/** The Code row a selection names: its loop, the code, and where the code is in the file when that is known. */
export interface TemplateCodeSelection {
  readonly ownerId: string;
  /** What the code belongs to: a loop's callback, or a function the template calls. */
  readonly host: TemplateCodeOwner;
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
  const shift = braceShift(owner);
  const range = start === undefined || code.from < 0 ? undefined : { from: start + code.from + shift, to: start + code.to + shift };
  assert(range === undefined || range.from < range.to, 'templateCodeSelectionOf: the code covers some text');
  return { ownerId, host: templateCodeOwnerKind(owner), code, range };
}

// A function read in a condition's branch, `cond && (() => { … })()`, is read with braces the file does not have
// there (astroTemplate.ts): its text starts one character later than its source says.
function braceShift(owner: EditorNode): number {
  if (owner.kind !== 'function' || owner.source === undefined || owner.start === undefined || owner.end === undefined) {
    return 0;
  }
  const written = owner.end - owner.start;
  assert(written === owner.source.length || written === owner.source.length - 2, 'braceShift: a function is read as written, or without its braces');
  return written === owner.source.length ? 0 : -1;
}

/** The names the code of the loops and functions around a node declares, outermost first. */
export function templateCodeNamesIn(ancestors: readonly EditorNode[]): readonly TemplateCodeName[] {
  assert(ancestors.length <= LIMITS.treeDepthMax + 1, 'templateCodeNamesIn: ancestors are bounded by the tree depth');
  const names: TemplateCodeName[] = [];
  for (const ancestor of ancestors) {
    names.push(...scopeNamesOf(ancestor));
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
