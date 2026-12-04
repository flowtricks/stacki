// A component placed on a page renders at once, even when it has required props: each required prop
// with a known set of choices and no value from its recipe (.stacki/components.json) or its own
// default starts on the first choice, as if the designer had picked it.
//
//   clinic: CollectionEntry<"clinics">   the collection's first entry, in the order its dropdown lists
//                                        them: `clinic={clinicsEastAustin}` and the frontmatter's
//                                        `const clinicsEastAustin = await getEntry('clinics', 'east-austin')`
//   size: "sm" | "lg"                    the first option
//   open: boolean                        false
//
// Never: an optional prop, a prop the recipe or the component already gives a value, a picture (no
// guessing which), a value only code can give. Only at insert time; instances already on a page keep
// what they have. Pure, apart from reading the entries, which the caller does first
// (requiredEntryCollections names them) so the insert stays one synchronous edit and one undo step.

import { assert } from '../../../shared/core/assert';
import { LIMITS } from '../../../shared/core/limits';
import type { Attr } from '../../../shared/page/pageNode';
import type { PropField } from '../../../shared/properties/propSchema';
import type { ScanComponent } from '../../../shared/properties/projectScan';
import { withEntryQuery, validEntryId } from '../../editor/entryQuery';
import type { FrontmatterPart } from '../../editor/frontmatterAdditions';
import type { EditorNode } from '../../editor/pageView';
import { optionAttr } from '../../features/props/propKinds';

/** The first entry of each collection a required entry prop names; undefined when it has none or could not be read. */
export type FirstEntries = ReadonlyMap<string, string | undefined>;

/** The page's frontmatter after the choices, and the instance with them set. */
export interface ChosenInstance<M extends FrontmatterPart> {
  readonly node: EditorNode;
  readonly model: M;
}

/** The collections whose first entry the instance's required entry props need, each once. */
export function requiredEntryCollections(node: EditorNode, components: readonly ScanComponent[]): readonly string[] {
  const out = new Set<string>();
  visit(node, (component) => {
    for (const field of requiredUnset(component.node, schemaOf(component.node, components))) {
      if (field.valueType?.kind === 'entry') {
        out.add(field.valueType.collection);
      }
    }
  });
  return [...out];
}

/**
 * The instance with each required, unset prop that has a known first choice set to it, and the
 * frontmatter `model` with the `getEntry` lines its entries need. Nodes are matched to their
 * component by `name` as the instance writes it before the page names its imports (a path, or a name).
 */
export function withRequiredChoices<M extends FrontmatterPart>(
  node: EditorNode,
  model: M,
  components: readonly ScanComponent[],
  firstEntries: FirstEntries,
): ChosenInstance<M> {
  let current = model;
  const choose = (target: EditorNode, depth: number): EditorNode => {
    assert(depth <= LIMITS.treeDepthMax, 'withRequiredChoices: the instance is no deeper than the page tree');
    if (target.kind !== 'component' && target.kind !== 'element') {
      return target;
    }
    const children = target.children?.map((child) => choose(child, depth + 1));
    if (target.kind !== 'component') {
      return children === undefined ? target : { ...target, children };
    }
    const added: Record<string, Attr> = {};
    for (const field of requiredUnset(target, schemaOf(target, components))) {
      const chosen = firstChoice(field, firstEntries, current);
      if (chosen !== undefined) {
        added[field.name] = chosen.value;
        current = chosen.model;
      }
    }
    const withChildren = children === undefined ? target : { ...target, children };
    return Object.keys(added).length === 0 ? withChildren : { ...withChildren, props: { ...target.props, ...added } };
  };
  const out = choose(node, 0);
  assert(out.id === node.id, 'withRequiredChoices: the instance keeps its id');
  assert(current.imports.length >= model.imports.length, 'withRequiredChoices: imports are only added');
  return { node: out, model: current };
}

// The first choice of one field, and the frontmatter it needs; undefined when the field has none to offer.
function firstChoice<M extends FrontmatterPart>(
  field: PropField,
  firstEntries: FirstEntries,
  model: M,
): { readonly value: Attr; readonly model: M } | undefined {
  if (field.valueType !== undefined) {
    if (field.valueType.kind !== 'entry') {
      // A Date or a picture: no first choice to make.
      return undefined;
    }
    const id = firstEntries.get(field.valueType.collection);
    if (id === undefined || !validEntryId(id)) {
      return undefined;
    }
    const added = withEntryQuery(model, { collection: field.valueType.collection, id });
    return { value: { type: 'expr', value: added.name }, model: added.model };
  }
  if (field.type === 'enum') {
    const first = field.options?.[0];
    return first === undefined || first === '' ? undefined : { value: optionAttr(field, first), model };
  }
  if (field.type === 'boolean') {
    return { value: { type: 'expr', value: 'false' }, model };
  }
  return undefined;
}

// The fields the component needs and the node does not give: declared without `?` and with no default of their own.
function requiredUnset(node: EditorNode, schema: readonly PropField[] | undefined): readonly PropField[] {
  assert(node.kind === 'component', 'requiredUnset: a component node');
  if (schema === undefined) {
    return [];
  }
  // A spread may carry any prop: nothing is chosen over it.
  if (Object.values(node.props ?? {}).some((attr) => attr?.type === 'spread')) {
    return [];
  }
  return schema.filter((field) => {
    if (field.optional) {
      return false;
    }
    if (field.default !== undefined || field.defaultExpr === true) {
      return false;
    }
    return node.props?.[field.name] === undefined;
  });
}

function schemaOf(node: EditorNode, components: readonly ScanComponent[]): readonly PropField[] | undefined {
  if (node.kind !== 'component') {
    return undefined;
  }
  const byPath = components.find((component) => component.path === node.name);
  return (byPath ?? components.find((component) => component.name === node.name))?.schema;
}

function visit(node: EditorNode, onComponent: (found: { readonly node: EditorNode }) => void): void {
  const pending: { readonly node: EditorNode; readonly depth: number }[] = [{ node, depth: 0 }];
  for (let visited = 0; pending.length > 0; visited++) {
    assert(visited < LIMITS.treeNodesMax, 'requiredEntryCollections: the instance is bounded');
    const next = pending.pop();
    assert(next !== undefined, 'requiredEntryCollections: a queued node');
    assert(next.depth <= LIMITS.treeDepthMax, 'requiredEntryCollections: depth is bounded');
    if (next.node.kind === 'component') {
      onComponent({ node: next.node });
    }
    if (next.node.kind === 'component' || next.node.kind === 'element') {
      for (const child of next.node.children ?? []) {
        pending.push({ node: child, depth: next.depth + 1 });
      }
    }
  }
}
