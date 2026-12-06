// Where a component's props go, read from its own source alone: which of its
// props it hands straight to a component it renders (`<Section theme={theme}>`,
// `{...Astro.props}`, `{...rest}`), and which component's props its Props type
// takes whole (`ComponentProps<typeof Section>`, `Pick<…>`, an imported
// `Props`). The links name the child by its import specifier; the caller, which
// has file access, turns that into the child's file, and
// shared/properties/propForwarding.ts types the props by them over the whole scan.
//
// Only a prop whose own type says nothing a control can use is "vague", and
// only a vague prop takes another's type: a prop the component types precisely
// keeps its own type, whatever it passes it to.

import ts from 'typescript';
import { assert } from '../../../shared/core/assert';
import { LIMITS } from '../../../shared/core/limits';
import type { ComponentPropModel, PropModel } from '../../../shared/properties/propModel';
import { PROP_FORWARD_LIMITS, type InheritedNames } from '../../../shared/properties/propForwarding';
import { isAstroProps, syntaxNodes } from '../astroSyntax';
import type { ParserNode } from '../astroParserTypes';
import type { Attr } from '../../../shared/page/pageNode';
import { parseTemplate } from '../astroTemplate';
import { readFence } from '../astroFence';
import { memberKey } from './propTypes';

/** A link as the source states it: the child is named by the specifier its import uses. */
export interface ForwardRead {
  readonly prop: string;
  readonly specifier: string;
  readonly target: string;
}

/** A Props type that takes a component's props whole, by the specifier that component is imported from. */
export interface InheritanceRead {
  readonly specifier: string;
  readonly names: InheritedNames;
}

export interface PropForwardsRead {
  readonly vague: readonly string[];
  readonly links: readonly ForwardRead[];
  readonly inherits: readonly InheritanceRead[];
}

const NOTHING: PropForwardsRead = { vague: [], links: [], inherits: [] };

// Type nodes walked to find the component types a Props is made of; a Props past this is not followed.
const TYPE_STEPS_MAX = 256;

/** Where the props of the component in `source` go; `model` is its prop model (readPropModel). */
export function readPropForwards(source: string, model: ComponentPropModel): PropForwardsRead {
  const fence = readFence(source);
  if (fence.kind !== 'fence') {
    return NOTHING;
  }
  const frontmatter = ts.createSourceFile('component.ts', fence.code, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const imports = astroImports(frontmatter);
  if (imports.components.size === 0 && imports.types.size === 0) {
    return NOTHING;
  }
  const vague = model.props.filter(isVague).map((prop) => prop.name);
  const names = model.props.map((prop) => prop.name);
  const locals = propLocals(frontmatter);
  const template = parseTemplate(source.slice(fence.length));
  const links = templateLinks(template.nodes, { imports: imports.components, locals, names: new Set(names), vague: new Set(vague) });
  const inherits = inheritedTypes(frontmatter, imports);
  assert(links.length <= PROP_FORWARD_LIMITS.linksMax, 'readPropForwards: links are bounded');
  assert(inherits.length <= PROP_FORWARD_LIMITS.inheritsMax, 'readPropForwards: inherited types are bounded');
  return { vague, links, inherits };
}

/**
 * Whether a prop's own type says nothing a control can use: no type, a type
 * the reader cannot settle, `any`/`unknown`, or plain `string` with no
 * `@format`. A choice, a number, a switch, a list or a group says something.
 */
export function isVague(prop: PropModel): boolean {
  const control = prop.control;
  switch (control.kind) {
    case 'code':
      return control.reason === 'untyped' || control.reason === 'unrecognized' || control.reason === 'opaque';
    case 'text': {
      if (control.format !== undefined || prop.format !== undefined) {
        return false;
      }
      if (prop.recognition.source !== 'type') {
        return true;
      }
      const words = prop.typeText
        .split('|')
        .map((word) => word.trim())
        .filter((word) => word !== '' && word !== 'undefined' && word !== 'null');
      return words.every((word) => word === 'string');
    }
    case 'number':
    case 'switch':
    case 'choice':
    case 'attributes':
    case 'list':
    case 'group':
    case 'callback':
    case 'entry':
    case 'date':
    case 'image':
    case 'record':
    case 'union':
      return false;
    default: {
      const exhaustive: never = control;
      return exhaustive;
    }
  }
}

// ---------------------------------------------------------------------------
// Imports and locals
// ---------------------------------------------------------------------------

interface AstroImports {
  // `import Section from './Section.astro'`: the local name a tag uses, and the specifier.
  readonly components: ReadonlyMap<string, string>;
  // `import type { Props as SectionProps } from './Section.astro'`: a component's Props under a local name.
  readonly types: ReadonlyMap<string, string>;
}

function astroImports(frontmatter: ts.SourceFile): AstroImports {
  const components = new Map<string, string>();
  const types = new Map<string, string>();
  for (const statement of frontmatter.statements) {
    if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier)) {
      continue;
    }
    const specifier = statement.moduleSpecifier.text;
    if (!/\.astro$/.test(specifier)) {
      continue;
    }
    const clause = statement.importClause;
    if (clause?.name !== undefined) {
      components.set(clause.name.text, specifier);
    }
    const bindings = clause?.namedBindings;
    if (bindings !== undefined && ts.isNamedImports(bindings)) {
      for (const element of bindings.elements) {
        if ((element.propertyName ?? element.name).text === 'Props') {
          types.set(element.name.text, specifier);
        }
      }
    }
  }
  return { components, types };
}

/** How the frontmatter names the props: each local a destructure binds, the rest, and names that hold them whole. */
export interface PropLocals {
  // `theme` → `theme`, `sectionTheme` → `theme` for `theme: sectionTheme`.
  readonly byLocal: ReadonlyMap<string, string>;
  // `rest` of `const { faqs, ...rest } = Astro.props`, with the props named before it.
  readonly rests: ReadonlyMap<string, ReadonlySet<string>>;
  // `props` of `const props = Astro.props`.
  readonly holders: ReadonlySet<string>;
}

export function propLocals(frontmatter: ts.SourceFile): PropLocals {
  const byLocal = new Map<string, string>();
  const rests = new Map<string, ReadonlySet<string>>();
  const holders = new Set<string>();
  const declarations = syntaxNodes(frontmatter).filter(ts.isVariableDeclaration);
  for (const declaration of declarations) {
    if (ts.isIdentifier(declaration.name) && isAstroProps(declaration.initializer)) {
      holders.add(declaration.name.text);
    }
  }
  for (const declaration of declarations) {
    const initializer = declaration.initializer;
    const fromProps = isAstroProps(initializer) || (initializer !== undefined && ts.isIdentifier(initializer) && holders.has(initializer.text));
    if (!fromProps || !ts.isObjectBindingPattern(declaration.name)) {
      continue;
    }
    const named = new Set<string>();
    for (const element of declaration.name.elements) {
      const prop = memberKey(element.propertyName ?? element.name);
      if (element.dotDotDotToken !== undefined && ts.isIdentifier(element.name)) {
        rests.set(element.name.text, named);
      } else if (prop !== undefined && ts.isIdentifier(element.name)) {
        named.add(prop);
        byLocal.set(element.name.text, prop);
      }
    }
  }
  assert(byLocal.size <= declarations.length * LIMITS.propSchemaFieldsMax, 'propLocals: one local per binding');
  return { byLocal, rests, holders };
}

// ---------------------------------------------------------------------------
// The template: what each child component element is passed
// ---------------------------------------------------------------------------

interface LinkScope {
  readonly imports: ReadonlyMap<string, string>;
  readonly locals: PropLocals;
  // Every prop of the component, for a spread of all of them.
  readonly names: ReadonlySet<string>;
  readonly vague: ReadonlySet<string>;
}

// Walks the template's nodes (bounded by the parser's own node limit) and
// collects each attribute of a child component that is one of this
// component's props passed straight through. A loop's parameter shadows a
// prop of the same name inside it, so a `.map((theme) => …)` passes no prop.
function templateLinks(nodes: readonly ParserNode[], scope: LinkScope): readonly ForwardRead[] {
  const links: ForwardRead[] = [];
  const pending: { readonly node: ParserNode; readonly shadowed: ReadonlySet<string> }[] = nodes.map((node) => ({ node, shadowed: new Set() }));
  for (let index = 0; index < pending.length && index < LIMITS.treeNodesMax; index++) {
    const entry = pending[index];
    assert(entry !== undefined, 'templateLinks: a queued node exists');
    const { node, shadowed } = entry;
    const inner = node.kind === 'map' ? new Set([...shadowed, ...identifiersOf(node.head)]) : shadowed;
    if (node.kind === 'component') {
      const specifier = scope.imports.get(node.name);
      if (specifier !== undefined) {
        for (const link of elementLinks(node.props ?? {}, specifier, scope, shadowed)) {
          if (links.length < PROP_FORWARD_LIMITS.linksMax) {
            links.push(link);
          }
        }
      }
    }
    for (const child of node.children ?? []) {
      pending.push({ node: child, shadowed: inner });
    }
  }
  return links;
}

function elementLinks(props: Readonly<Record<string, Attr>>, specifier: string, scope: LinkScope, shadowed: ReadonlySet<string>): readonly ForwardRead[] {
  const out: ForwardRead[] = [];
  for (const [attribute, value] of Object.entries(props)) {
    if (value.type === 'expr') {
      const prop = passedProp(value.value.trim(), scope.locals, shadowed);
      if (prop !== undefined && scope.vague.has(prop)) {
        out.push({ prop, specifier, target: attribute });
      }
      continue;
    }
    if (value.type !== 'spread') {
      continue;
    }
    // A spread passes each prop under its own name: all of them, or those a rest did not take first.
    const spread = value.value.trim();
    const all = spread === 'Astro.props' || (scope.locals.holders.has(spread) && !shadowed.has(spread));
    const taken = shadowed.has(spread) ? undefined : scope.locals.rests.get(spread);
    if (!all && taken === undefined) {
      continue;
    }
    for (const name of scope.names) {
      if (scope.vague.has(name) && taken?.has(name) !== true) {
        out.push({ prop: name, specifier, target: name });
      }
    }
  }
  return out;
}

const IDENTIFIER_RE = /^[A-Za-z_$][\w$]*$/;
const MEMBER_RE = /^([A-Za-z_$][\w$]*)\.([A-Za-z_$][\w$]*)$/;
const ASTRO_PROPS_MEMBER_RE = /^Astro\.props\.([A-Za-z_$][\w$]*)$/;

// The prop an attribute's expression IS, when it is one and nothing else:
// `theme`, `sectionTheme` (a renamed destructure), `props.theme`,
// `Astro.props.theme`. `theme ?? "light"` or `dark ? "dark" : theme` is a
// value made from the prop, not the prop, and passes nothing.
function passedProp(expression: string, locals: PropLocals, shadowed: ReadonlySet<string>): string | undefined {
  const fromAstro = ASTRO_PROPS_MEMBER_RE.exec(expression);
  if (fromAstro !== null) {
    return fromAstro[1];
  }
  const member = MEMBER_RE.exec(expression);
  if (member !== null) {
    const holder = member[1] ?? '';
    return locals.holders.has(holder) && !shadowed.has(holder) ? member[2] : undefined;
  }
  if (!IDENTIFIER_RE.test(expression) || shadowed.has(expression)) {
    return undefined;
  }
  return locals.byLocal.get(expression);
}

// The names a loop's head binds (`items.map((theme, index) =>`): every identifier in it, which over-shadows safely.
function identifiersOf(head: string): readonly string[] {
  return [...head.matchAll(/[A-Za-z_$][\w$]*/g)].map((match) => match[0]).slice(0, LIMITS.propSchemaFieldsMax);
}

// ---------------------------------------------------------------------------
// The Props type: which component's props it takes whole
// ---------------------------------------------------------------------------

type TypeOrHeritage = ts.TypeNode | ts.ExpressionWithTypeArguments;

// The component types the Props type is made of, through intersections,
// unions, `extends`, parentheses, local aliases and interfaces, and the
// utility types that keep a type's members (`Partial`, `Readonly`, `Required`)
// or narrow them (`Pick`, `Omit`). Bounded by a step budget, so a type that
// names itself ends.
function inheritedTypes(frontmatter: ts.SourceFile, imports: AstroImports): readonly InheritanceRead[] {
  const declarations = new Map<string, ts.InterfaceDeclaration | ts.TypeAliasDeclaration>();
  for (const statement of frontmatter.statements) {
    if ((ts.isInterfaceDeclaration(statement) || ts.isTypeAliasDeclaration(statement)) && !declarations.has(statement.name.text)) {
      declarations.set(statement.name.text, statement);
    }
  }
  const props = declarations.get('Props');
  if (props === undefined) {
    return [];
  }
  const out: InheritanceRead[] = [];
  const seen = new Set<string>(['Props']);
  let steps = 0;
  const take = () => {
    steps++;
    return steps <= TYPE_STEPS_MAX;
  };
  for (const node of declarationParts(props)) {
    for (const found of componentTypes(node, { declarations, imports, seen, take }, 0)) {
      if (out.length < PROP_FORWARD_LIMITS.inheritsMax && !out.some((entry) => entry.specifier === found.specifier)) {
        out.push(found);
      }
    }
  }
  return out;
}

function declarationParts(declaration: ts.InterfaceDeclaration | ts.TypeAliasDeclaration): readonly TypeOrHeritage[] {
  if (ts.isTypeAliasDeclaration(declaration)) {
    return [declaration.type];
  }
  return (declaration.heritageClauses ?? []).flatMap((clause) => [...clause.types]);
}

interface TypeWalk {
  readonly declarations: ReadonlyMap<string, ts.InterfaceDeclaration | ts.TypeAliasDeclaration>;
  readonly imports: AstroImports;
  readonly seen: Set<string>;
  // One step of the budget over the whole Props type; false once it is spent.
  readonly take: () => boolean;
}

// The recursion follows the type's own nesting, as deep as LIMITS.treeDepthMax;
// `walk.take` caps the steps over the whole Props type at TYPE_STEPS_MAX.
function componentTypes(node: TypeOrHeritage, walk: TypeWalk, depth: number): readonly InheritanceRead[] {
  if (depth > LIMITS.treeDepthMax || !walk.take()) {
    return [];
  }
  if (ts.isParenthesizedTypeNode(node)) {
    return componentTypes(node.type, walk, depth + 1);
  }
  if (ts.isIntersectionTypeNode(node) || ts.isUnionTypeNode(node)) {
    return node.types.flatMap((child) => componentTypes(child, walk, depth + 1));
  }
  const reference = referenceOf(node);
  if (reference === undefined) {
    return [];
  }
  const { name, typeArguments } = reference;
  const first = typeArguments[0];
  if (name === 'ComponentProps') {
    const specifier =
      first !== undefined && ts.isTypeQueryNode(first) && ts.isIdentifier(first.exprName) ? walk.imports.components.get(first.exprName.text) : undefined;
    return specifier === undefined ? [] : [{ specifier, names: { kind: 'all', except: [] } }];
  }
  if (name === 'Partial' || name === 'Readonly' || name === 'Required') {
    return first === undefined ? [] : componentTypes(first, walk, depth + 1);
  }
  if (name === 'Pick' || name === 'Omit') {
    const keys = typeArguments[1] === undefined ? undefined : literalKeys(typeArguments[1]);
    if (first === undefined || keys === undefined) {
      return [];
    }
    return componentTypes(first, walk, depth + 1).map((found) => ({ ...found, names: narrowed(found.names, name, keys) }));
  }
  const imported = walk.imports.types.get(name);
  if (imported !== undefined) {
    return [{ specifier: imported, names: { kind: 'all', except: [] } }];
  }
  const declaration = walk.declarations.get(name);
  if (declaration === undefined || walk.seen.has(name)) {
    return [];
  }
  walk.seen.add(name);
  return declarationParts(declaration).flatMap((part) => componentTypes(part, walk, depth + 1));
}

function referenceOf(node: TypeOrHeritage): { readonly name: string; readonly typeArguments: readonly ts.TypeNode[] } | undefined {
  if (ts.isTypeReferenceNode(node) && ts.isIdentifier(node.typeName)) {
    return { name: node.typeName.text, typeArguments: node.typeArguments ?? [] };
  }
  if (ts.isExpressionWithTypeArguments(node) && ts.isIdentifier(node.expression)) {
    return { name: node.expression.text, typeArguments: node.typeArguments ?? [] };
  }
  return undefined;
}

// `'theme' | 'paddingTop'`: the keys a Pick or an Omit names, when each is a word.
function literalKeys(node: ts.TypeNode): readonly string[] | undefined {
  const parts = ts.isUnionTypeNode(node) ? node.types : [node];
  const keys: string[] = [];
  for (const part of parts) {
    if (!ts.isLiteralTypeNode(part) || !ts.isStringLiteral(part.literal)) {
      return undefined;
    }
    keys.push(part.literal.text);
  }
  return keys.slice(0, LIMITS.propSchemaFieldsMax);
}

function narrowed(names: InheritedNames, by: 'Pick' | 'Omit', keys: readonly string[]): InheritedNames {
  switch (names.kind) {
    case 'all':
      return by === 'Pick'
        ? { kind: 'only', names: keys.filter((key) => !names.except.includes(key)) }
        : { kind: 'all', except: [...new Set([...names.except, ...keys])] };
    case 'only':
      return { kind: 'only', names: names.names.filter((name) => (by === 'Pick' ? keys.includes(name) : !keys.includes(name))) };
    default: {
      const exhaustive: never = names;
      return exhaustive;
    }
  }
}
