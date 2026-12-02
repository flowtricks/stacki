// How the data picker nests its groups. Pure, so the tests can pin it without a renderer.
//
// What comes from a page's frontmatter belongs to ONE group, the frontmatter's: its own variables and
// functions, then its "Imports" (images and other assets) and its "Imported files" (data and code modules it
// imports), each a collapsible part under the frontmatter heading. The project's data files the page does NOT
// import yet are a different thing, so they have a group of their own, "Project data (not imported)", with one
// collapsible part per file. Content collections stay their own group: they come from the project's content
// config, not from the frontmatter.
//
// Every row is a root of the tree. A root's `section` says its group and its `part` (or, for a project data
// file, its section) says which collapsible part of that group it sits in.

import { assert } from '../../../shared/core/assert';
import { IMPORTED_FILES_PART, IMPORTS_PART, isFrontmatterPart } from '../../editor/dataParts';
import { LIMITS } from '../../../shared/core/limits';
import type { Translator } from '../../../shared/properties/i18n/messageRef';
import { ENGLISH_TRANSLATE } from '../../../shared/properties/i18n/englishTranslator';
import { dataFileOfSection, sectionHeading, type DataOrigin } from './dataPickerModel';

/** The group of the project's data files the page does not import. */
export const PROJECT_FILES_GROUP = 'project-files';

/** The parts of the frontmatter group, in the order they are listed after its own variables. */
const PART_ORDER: readonly string[] = [IMPORTS_PART, IMPORTED_FILES_PART];

export interface SlotNode {
  readonly path: string;
  readonly section?: string | undefined;
  readonly part?: string | undefined;
}

/** Where a root is drawn: the group it is in, and the collapsible part of that group, if it has one. */
export interface Slot {
  /** The group's key: its section, or PROJECT_FILES_GROUP for every project data file. */
  readonly group: string | undefined;
  /** The part's key; undefined for a root that sits directly in its group. */
  readonly part: string | undefined;
  /** What the part is: one of the frontmatter's, or a project data file. */
  readonly partKind: 'imports' | 'imported-files' | 'file' | undefined;
}

/** The key a frontmatter part folds under. */
export function frontmatterPartKey(part: string): string {
  assert(isFrontmatterPart(part), 'frontmatterPartKey: a part of the frontmatter');
  return `frontmatter#${part}`;
}

/** The slot `node` is drawn in. */
export function slotOf(node: SlotNode): Slot {
  const file = dataFileOfSection(node.section);
  if (file !== undefined) {
    return { group: PROJECT_FILES_GROUP, part: node.section, partKind: 'file' };
  }
  if (node.section === 'frontmatter' && isFrontmatterPart(node.part)) {
    return { group: 'frontmatter', part: frontmatterPartKey(node.part), partKind: node.part };
  }
  return { group: node.section, part: undefined, partKind: undefined };
}

/**
 * `tree` with each run of the frontmatter group's roots in the order its parts are drawn: its own variables, then
 * Imports, then Imported files. Stable, so nothing else moves, and a tree whose roots are already in that order is
 * returned as it is.
 */
export function orderFrontmatterParts<Node extends SlotNode>(tree: readonly Node[]): readonly Node[] {
  assert(tree.length <= LIMITS.treeNodesMax, 'orderFrontmatterParts: the tree is bounded');
  const rank = (node: Node): number => {
    const found = node.part === undefined ? -1 : PART_ORDER.indexOf(node.part);
    return found + 1;
  };
  const out: Node[] = [];
  for (let start = 0; start < tree.length;) {
    const section = tree[start]?.section;
    let end = start;
    while (end < tree.length && tree[end]?.section === section) {
      end++;
    }
    const run = tree.slice(start, end);
    out.push(...(section === 'frontmatter' ? [...run].sort((left, right) => rank(left) - rank(right)) : run));
    start = end;
  }
  assert(out.length === tree.length, 'orderFrontmatterParts: every root is kept');
  return out;
}

/** The keys under which `node`'s group and part fold, as they fold while the picker is `folding`. */
export function foldKeysOf(node: SlotNode, folding: 'folded' | 'open'): { readonly group: string | undefined; readonly part: string | undefined } {
  const slot = slotOf(node);
  const folds = folding === 'folded';
  // Collections and the project's unimported files fold where the picker folds them; the frontmatter never does.
  const groupFolds = folds && (slot.group === 'collections' || slot.group === PROJECT_FILES_GROUP);
  // The frontmatter's parts always fold, as they are quiet; a project data file's part folds with its group.
  const partFolds = slot.partKind === 'file' ? folds : slot.part !== undefined;
  return { group: groupFolds ? slot.group : undefined, part: partFolds ? slot.part : undefined };
}

/** The keys that start open on their own: the imported files are data the page reads already, so they are shown. */
export function startOpenKeys(tree: readonly SlotNode[]): readonly string[] {
  return tree.some((node) => slotOf(node).partKind === 'imported-files') ? [frontmatterPartKey(IMPORTED_FILES_PART)] : [];
}

/** How many roots sit under `key` (a group or a part), for its count badge. */
export function rootCountOf(tree: readonly SlotNode[], key: string): number {
  let count = 0;
  for (const node of tree) {
    const slot = slotOf(node);
    if (slot.group === key || slot.part === key) {
      count++;
    }
  }
  assert(count <= tree.length, 'rootCountOf: a count never exceeds the roots');
  return count;
}

/** A part's heading, in the words the Settings lists use for the same things. */
export function partHeading(node: SlotNode, translate: Translator = ENGLISH_TRANSLATE): string | undefined {
  const slot = slotOf(node);
  switch (slot.partKind) {
    case 'imports':
      return translate('props.dataPicker.section.imports');
    case 'imported-files':
      return translate('props.dataPicker.section.importedFiles');
    case 'file': {
      const file = dataFileOfSection(node.section);
      assert(file !== undefined, 'partHeading: a project data file names its file');
      return file.startsWith('src/') ? file.slice('src/'.length) : file;
    }
    case undefined:
      return undefined;
    default: {
      const exhaustive: never = slot.partKind;
      return exhaustive;
    }
  }
}

/**
 * Where a search result lives, as a breadcrumb ("Frontmatter › Imports"), for a root that sits in a part of its
 * group. Search lists rows flat, so this is what keeps their context; a root directly in its group has none.
 */
export function partContext(node: SlotNode, origin: DataOrigin | undefined, translate: Translator = ENGLISH_TRANSLATE): string | undefined {
  const slot = slotOf(node);
  const part = partHeading(node, translate);
  if (part === undefined) {
    return undefined;
  }
  const group = slot.group === PROJECT_FILES_GROUP ? translate('props.dataPicker.section.projectFiles') : sectionHeading(slot.group ?? '', origin, translate);
  return group === undefined ? part : `${group} › ${part}`;
}
