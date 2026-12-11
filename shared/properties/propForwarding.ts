// A component often hands its own props straight to a component it renders:
// FaqSection takes `theme` and writes `<Section theme={theme}>`. FaqSection's
// own type for `theme` says little (nothing, `string`, `any`), while Section's
// says everything a panel needs: the words it takes, its default, its doc. This
// module gives such a prop the type of the prop it ends up as, so the panel of
// the component that passes it draws the same control as the one that takes it.
//
// Each producer (Desktop's scan, Studio's) reads every component's links on its
// own, from that component's source alone (electron/parse/propModel/propForwards.ts),
// and hands all of them here once per scan. Resolution is pure: it reads no file
// and works on schemas already read, so it costs nothing to opening a project
// beyond a few passes over data in memory. A rescan resolves again from scratch,
// which is the whole of its invalidation.
//
// The resolution is a fixed point, not a recursion: each pass lets every vague
// prop take the type its targets had after the pass before, so a chain of n
// hops settles in n passes, a cycle of vague props settles at once (none of them
// ever has a type to give), and the pass count is the hop bound.

import { assert } from '../core/assert';
import { LIMITS, PLATFORM_LIMITS } from '../core/limits';
import { definedFields } from '../core/boundary';
import type { PropDefault, PropField } from './propSchema';

export const PROP_FORWARD_LIMITS = {
  // Hops from a prop to the component whose type it takes: FaqSection → Section is one. A chain visits each
  // component once at most, so the pass loop below also stops at the number of components.
  hopsMax: PLATFORM_LIMITS.arrayLengthMax,
  // Attributes one component passes a prop through; each is one attribute of one child element.
  linksMax: PLATFORM_LIMITS.arrayLengthMax,
  // Whole component types one Props names (`ComponentProps<typeof Section>`, `SectionProps`).
  inheritsMax: PLATFORM_LIMITS.arrayLengthMax,
  // The name of the component a field takes its type from, as the field carries it.
  componentNameCharsMax: LIMITS.tagNameCharsMax,
} as const;

/** One prop passed straight to a prop of a component this one renders: `<Section theme={theme}>`. */
export interface PropLink {
  // The prop of the component that passes it.
  readonly prop: string;
  // The project-relative file of the component it is passed to.
  readonly file: string;
  // The prop it is passed as there.
  readonly target: string;
}

/** Which of a component's props a type takes whole: all but some, or only some (`Pick`). */
export type InheritedNames = { readonly kind: 'all'; readonly except: readonly string[] } | { readonly kind: 'only'; readonly names: readonly string[] };

/** A Props type made of another component's props: `ComponentProps<typeof Section>`, `Pick<…>`, an imported `Props`. */
export interface PropInheritance {
  readonly file: string;
  readonly names: InheritedNames;
}

/** What one component's source says about where its props go. */
export interface PropForwards {
  // The props whose own type says nothing a control can use (untyped, `string`, `any`): only these take another's type.
  readonly vague: readonly string[];
  readonly links: readonly PropLink[];
  readonly inherits: readonly PropInheritance[];
}

/** One component as resolution sees it. `file` is its project-relative path, the key links name. */
export interface ForwardingComponent {
  readonly file: string;
  readonly name: string;
  readonly schema: readonly PropField[];
  readonly forwards: PropForwards | undefined;
}

/** The keys that say what kind of value a field takes: what a forwarded prop takes from its target. */
type TypeKey =
  | 'type'
  | 'options'
  | 'numeric'
  | 'expressionOptions'
  | 'codeKind'
  | 'typeText'
  | 'valueType'
  | 'min'
  | 'max'
  | 'step'
  | 'minExclusive'
  | 'maxExclusive'
  | 'shape'
  | 'shapeIsList'
  | 'itemKind'
  | 'itemVariants'
  | 'format';
type TypePart = Pick<PropField, TypeKey>;
/** The keys that say what the prop is to its own component: kept whatever its type becomes. */
type OwnKey = 'name' | 'optional' | 'default' | 'defaultExpr' | 'computedDefault' | 'defaultAsset' | 'hint' | 'doc' | 'unions' | 'deprecated' | 'usage';
type OwnPart = Pick<PropField, OwnKey>;
// Every key of a field is a type key, an own key or the forwarding mark: a key
// added to PropField and left out of both lists is a compile error here, not a
// key forwarding drops without a word.
type UncoveredKey = Exclude<keyof PropField, TypeKey | OwnKey | 'forwardedFrom'>;
const KEYS_COVERED: [UncoveredKey] extends [never] ? true : never = true;

/**
 * Every component's schema with its forwarded props typed by where they end
 * up. Components without forwards come back as they were (the same array), so
 * a caller can tell what changed by identity.
 */
export function resolveForwardedSchemas(components: readonly ForwardingComponent[]): ReadonlyMap<string, readonly PropField[]> {
  assert(components.length <= LIMITS.scanEntriesMax, 'resolveForwardedSchemas: components are bounded');
  assert(KEYS_COVERED, 'resolveForwardedSchemas: every field key is a type key or an own key');
  const byFile = new Map<string, ForwardingComponent>();
  for (const component of components) {
    if (!byFile.has(component.file)) {
      byFile.set(component.file, component);
    }
  }
  let current: ReadonlyMap<string, Resolved> = new Map(
    [...byFile.values()].map((component) => [component.file, { schema: component.schema, vague: new Set(component.forwards?.vague ?? []) }]),
  );
  for (let pass = 0; pass < Math.min(byFile.size + 1, PROP_FORWARD_LIMITS.hopsMax); pass++) {
    const next = new Map(current);
    let changed = false;
    for (const component of byFile.values()) {
      if (component.forwards === undefined) {
        continue;
      }
      const resolved = resolveOne(component, component.forwards, current, byFile);
      const previous = current.get(component.file);
      assert(previous !== undefined, 'resolveForwardedSchemas: every component has a previous pass');
      if (JSON.stringify(resolved.schema) !== JSON.stringify(previous.schema)) {
        changed = true;
      }
      next.set(component.file, resolved);
    }
    current = next;
    if (!changed) {
      break;
    }
  }
  const out = new Map<string, readonly PropField[]>([...current].map(([file, resolved]) => [file, resolved.schema]));
  assert(out.size === byFile.size, 'resolveForwardedSchemas: one schema per component');
  return out;
}

interface Resolved {
  readonly schema: readonly PropField[];
  // Names whose field still says nothing a control can use, after this pass.
  readonly vague: ReadonlySet<string>;
}

interface Target {
  readonly field: PropField;
  readonly component: string;
}

// One pass over one component: from its own schema, never from the last pass's
// answer for it, so a pass can only add what its targets now say.
function resolveOne(
  component: ForwardingComponent,
  forwards: PropForwards,
  previous: ReadonlyMap<string, Resolved>,
  byFile: ReadonlyMap<string, ForwardingComponent>,
): Resolved {
  const vague = new Set(forwards.vague);
  const own = new Set(component.schema.map((field) => field.name));
  const targets = new Map<string, Target[]>();
  const added: string[] = [];
  const addTarget = (name: string, target: Target | undefined) => {
    if (target === undefined) {
      return;
    }
    const list = targets.get(name) ?? [];
    list.push(target);
    targets.set(name, list);
  };
  for (const inheritance of forwards.inherits.slice(0, PROP_FORWARD_LIMITS.inheritsMax)) {
    const from = previous.get(inheritance.file);
    const name = targetName(byFile, inheritance.file);
    if (from === undefined || name === undefined || inheritance.file === component.file) {
      continue;
    }
    for (const field of from.schema) {
      if (!inherits(inheritance.names, field.name)) {
        continue;
      }
      if (!own.has(field.name) && !added.includes(field.name)) {
        added.push(field.name);
      }
      addTarget(field.name, preciseTarget(from, field, name));
    }
  }
  for (const link of forwards.links.slice(0, PROP_FORWARD_LIMITS.linksMax)) {
    const from = previous.get(link.file);
    const name = targetName(byFile, link.file);
    const field = from?.schema.find((candidate) => candidate.name === link.target);
    if (from === undefined || name === undefined || field === undefined || !vague.has(link.prop)) {
      continue;
    }
    addTarget(link.prop, preciseTarget(from, field, name));
  }
  const fields: PropField[] = [];
  let typedCount = 0;
  for (const field of component.schema) {
    const typed = vague.has(field.name) ? adopted(field, targets.get(field.name) ?? []) : undefined;
    if (typed !== undefined) {
      vague.delete(field.name);
      typedCount++;
    }
    fields.push(typed ?? field);
  }
  for (const name of added) {
    if (fields.length >= LIMITS.propSchemaFieldsMax) {
      break;
    }
    const list = targets.get(name) ?? [];
    const typed = adopted(undefined, list);
    const copied = typed ?? inheritedCopy(name, previous, forwards, byFile);
    if (copied === undefined) {
      continue;
    }
    if (typed === undefined) {
      vague.add(name);
    }
    fields.push(copied);
  }
  assert(fields.length >= component.schema.length, 'resolveOne: forwarding never drops a field');
  assert(new Set(fields.map((field) => field.name)).size === fields.length, 'resolveOne: field names stay unique');
  // Nothing typed and nothing added: the component's own array, so a caller can tell by identity.
  const untouched = typedCount === 0 && fields.length === component.schema.length;
  return { schema: untouched ? component.schema : fields, vague };
}

// The name a field typed from this component carries: one line within the
// bound the scan contract holds it to, or the component gives no type.
function targetName(byFile: ReadonlyMap<string, ForwardingComponent>, file: string): string | undefined {
  const name = byFile.get(file)?.name;
  if (name === undefined || name.length === 0 || name.length > PROP_FORWARD_LIMITS.componentNameCharsMax || /[\u0000-\u001f\u007f]/.test(name)) {
    return undefined;
  }
  return name;
}

// A target only gives a type it has: a field that is itself vague in its own
// component (and not yet typed by forwarding) gives nothing.
function preciseTarget(from: Resolved, field: PropField, component: string): Target | undefined {
  if (from.vague.has(field.name)) {
    return undefined;
  }
  return { field, component: field.forwardedFrom ?? component };
}

// A prop a Props type takes whole from another component, whose own field there
// is vague: it is still one of this component's props, as that one states it.
function inheritedCopy(
  name: string,
  previous: ReadonlyMap<string, Resolved>,
  forwards: PropForwards,
  byFile: ReadonlyMap<string, ForwardingComponent>,
): PropField | undefined {
  for (const inheritance of forwards.inherits) {
    const field = previous.get(inheritance.file)?.schema.find((candidate) => candidate.name === name);
    if (field !== undefined && byFile.has(inheritance.file) && inherits(inheritance.names, name)) {
      return inheritedField(field);
    }
  }
  return undefined;
}

function inherits(names: InheritedNames, name: string): boolean {
  switch (names.kind) {
    case 'all':
      return !names.except.includes(name);
    case 'only':
      return names.names.includes(name);
    default: {
      const exhaustive: never = names;
      return exhaustive;
    }
  }
}

/**
 * A field typed by its targets, or undefined when they do not agree on one:
 * one type they all state, or the options every one of them takes when each is
 * a choice. The prop keeps its own name, presence, default and doc where it has
 * them; where it does not, it takes the targets' (a literal default only: an
 * expression is code in the other component's scope).
 */
function adopted(field: PropField | undefined, targets: readonly Target[]): PropField | undefined {
  const first = targets[0];
  if (first === undefined) {
    return undefined;
  }
  const type = agreedType(targets.map((target) => typePart(target.field)));
  if (type === undefined) {
    return undefined;
  }
  const base: OwnPart = field === undefined ? { name: first.field.name, optional: targets.every((target) => target.field.optional) } : ownPart(field);
  const ownDefault = field?.default !== undefined;
  const shared = ownDefault ? undefined : agreedDefault(targets);
  const documentation = field?.doc ?? agreedText(targets.map((target) => target.field.doc));
  const hint = ownDefault || shared !== undefined ? field?.hint : (field?.hint ?? agreedText(targets.map((target) => target.field.hint)));
  const out: PropField = {
    ...base,
    ...type,
    ...(shared === undefined ? {} : { default: shared }),
    ...(documentation === undefined ? {} : { doc: documentation }),
    ...(hint === undefined ? {} : { hint }),
    forwardedFrom: first.component,
  };
  assert(out.name === (field?.name ?? first.field.name), 'adopted: the prop keeps its name');
  assert(out.forwardedFrom !== undefined, 'adopted: a typed prop says where its type is from');
  return out;
}

function typePart(field: PropField): TypePart {
  const part: TypePart = {
    type: field.type,
    ...definedFields({
      options: field.options,
      numeric: field.numeric,
      expressionOptions: field.expressionOptions,
      codeKind: field.codeKind,
      typeText: field.typeText,
      valueType: field.valueType,
      min: field.min,
      max: field.max,
      step: field.step,
      minExclusive: field.minExclusive,
      maxExclusive: field.maxExclusive,
      shape: field.shape,
      shapeIsList: field.shapeIsList,
      itemKind: field.itemKind,
      itemVariants: field.itemVariants,
      format: field.format,
    }),
  };
  assert(part.type === field.type, 'typePart: the type is kept');
  return part;
}

// The one type every target states, or the choice of the options they all take.
function agreedType(parts: readonly TypePart[]): TypePart | undefined {
  const first = parts[0];
  assert(first !== undefined, 'agreedType: there is a target');
  const text = JSON.stringify(first);
  if (parts.every((part) => JSON.stringify(part) === text)) {
    return first;
  }
  if (!parts.every((part) => part.type === 'enum' && part.numeric === first.numeric)) {
    return undefined;
  }
  const options = (first.options ?? []).filter((option) => parts.every((part) => part.options?.includes(option) === true));
  if (options.length < 2) {
    return undefined;
  }
  const written = (first.expressionOptions ?? []).filter((option) => options.includes(option));
  return {
    type: 'enum',
    options,
    ...(first.numeric === true ? { numeric: true } : {}),
    ...(written.length > 0 ? { expressionOptions: written } : {}),
  };
}

// A doc or hint the targets all say the same way; targets that say different things say nothing for the prop.
function agreedText(texts: readonly (string | undefined)[]): string | undefined {
  const first = texts[0];
  return first !== undefined && texts.every((text) => text === first) ? first : undefined;
}

function agreedDefault(targets: readonly Target[]): PropDefault | undefined {
  const values = targets.map((target) => (target.field.defaultExpr === true ? undefined : target.field.default));
  const first = values[0];
  return first !== undefined && values.every((value) => value === first) ? first : undefined;
}

// What the prop says about itself, which forwarding never replaces.
function ownPart(field: PropField): OwnPart {
  const part: OwnPart = {
    name: field.name,
    optional: field.optional,
    ...definedFields({
      defaultExpr: field.defaultExpr,
      computedDefault: field.computedDefault,
      defaultAsset: field.defaultAsset,
      hint: field.hint,
      doc: field.doc,
      unions: field.unions,
      deprecated: field.deprecated,
      usage: field.usage,
    }),
    // An explicit undefined default is part of the schema's protocol (propSchema.ts parseField).
    ...('default' in field ? { default: field.default } : {}),
  };
  assert(part.name === field.name, 'ownPart: the prop keeps its name');
  return part;
}

// Another component's field as one of this component's: its type, presence,
// doc and literal default, without what describes that component rather than
// the prop (its union tables, its computed default, whether it reads the prop).
function inheritedField(field: PropField): PropField {
  const literal = field.defaultExpr === true ? undefined : field.default;
  const out: PropField = {
    name: field.name,
    optional: field.optional,
    ...typePart(field),
    ...definedFields({ default: literal, hint: field.hint, doc: field.doc, deprecated: field.deprecated }),
  };
  assert(out.type === field.type, 'inheritedField: the type is kept');
  return out;
}
