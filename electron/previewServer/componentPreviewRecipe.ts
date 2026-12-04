// What a component preview renders when the project gives the component an insertion recipe.
//
// `.stacki/components.json` says what a component holds when it is inserted: its props, its text,
// or the components and elements nested in it (shared/properties/componentDefaults.ts). A preview
// of the component, in the Components panel's hover card or in an insert palette card, shows that
// same thing, so what is previewed is what the insert produces. A component without a recipe, an
// unreadable file or a recipe that does not resolve keeps the preview's own inputs (componentPreview.ts).
//
// This runs inside the project's dev server, so it imports only unpacked runtime modules
// (electron/parse and shared). It reads source; it never evaluates it.
import * as fs from 'node:fs';
import * as path from 'node:path';
import { assert } from '../../shared/core/assert';
import {
  COMPONENT_DEFAULTS_FILE,
  parseDefaultsSource,
  RECIPE_WALK_LIMITS,
  resolveComponentRecipeTree,
  type ComponentDefaults,
  type DefaultComponent,
  type DefaultValue,
  type RecipeChild,
  type ResolvedContent,
  type ResolvedNode,
  type ResolvedRecipe,
} from '../../shared/properties/componentDefaults';
import { defaultSlotInline, parsePropSchema, parseSlots } from '../parse/astroParser';
import { parseAttrs } from '../parse/astroAttrs';
import { scanTag } from '../parse/astroTag';
import { literalProps, type PreviewImport } from './componentPreviewContext';
import { defaultAttributes, isFragmentTag, withoutMissingAssets } from '../../shared/properties/componentDefaultValues';
import { PLATFORM_LIMITS } from '../../shared/core/limits';
import { starterDefaults } from '../../shared/properties/componentStarterDefaults';

export const RECIPE_LIMITS = {
  /**
   * Distinct slots one component's recipe children fill. Astro names a child's slot when it compiles
   * the template, so the node component has a fixed number of slot positions; a recipe that needs
   * more is previewed without it.
   */
  slotsMax: 8,
} as const satisfies Record<string, number>;

/**
 * A recipe node as the route renders it. A component's children are grouped by the slot they go
 * to, because the node component places each group in one of its fixed slot positions.
 */
export type PreviewRecipeNode =
  | { readonly literal: string }
  | { readonly element: string; readonly props: Readonly<Record<string, DefaultValue>>; readonly content: PreviewRecipeContent<readonly PreviewRecipeNode[]> }
  | {
      readonly component: string;
      readonly props: Readonly<Record<string, DefaultValue>>;
      readonly content: PreviewRecipeContent<readonly PreviewRecipeSlot[]>;
    };

export type PreviewRecipeContent<Children> =
  { readonly kind: 'empty' } | { readonly kind: 'text'; readonly text: string } | { readonly kind: 'children'; readonly children: Children };

export interface PreviewRecipeSlot {
  readonly name: string;
  readonly children: readonly PreviewRecipeNode[];
}

export interface PreviewRecipe {
  readonly recipe: ResolvedRecipe;
  /** The owner and its children as the route renders them. */
  readonly node: Extract<PreviewRecipeNode, { readonly component: string }>;
  /** Every component file the recipe renders, the owner first, each once, for the route to load. */
  readonly files: readonly string[];
  /** The imported files and lists among its defaults, which the route's module holds as code (previewModuleSource). */
  readonly code?: PreviewCode;
}

export interface PreviewCode {
  readonly imports: readonly string[];
  /** A prop's stand-in string, and the expression the module writes in its place. */
  readonly values: readonly (readonly [string, string])[];
}

/** The file the defaults live in, absolute, so the route can watch it. */
export function previewDefaultsPath(projectDirectory: string): string {
  assert(path.isAbsolute(projectDirectory), 'Preview defaults: the project directory is absolute');
  return path.join(projectDirectory, COMPONENT_DEFAULTS_FILE);
}

/**
 * The project's insertion recipes, or undefined when it has none. A file that does not parse is the
 * project's to fix in the defaults editor, which reports it; a preview just goes without it.
 */
export function readPreviewDefaults(projectDirectory: string): ComponentDefaults | undefined {
  const file = previewDefaultsPath(projectDirectory);
  let source: string;
  try {
    // Any recipe file the platform can hold as one string is read (AGENTS.md rule 11): its UTF-8 byte length is never
    // smaller than its UTF-16 unit count, so a file within the string ceiling always decodes.
    if (fs.statSync(file).size > PLATFORM_LIMITS.stringUnitsMax) {
      return undefined;
    }
    source = fs.readFileSync(file, 'utf8');
  } catch {
    // No defaults file: the project never saved a recipe.
    return undefined;
  }
  const parsed = parseDefaultsSource(source);
  return parsed.ok ? parsed.value : undefined;
}

/**
 * The recipes an insert uses when the project has saved none: the starter recipes over the project's components
 * (`files`, project-relative), as Desktop's and Studio's defaults hosts give them. A card draws what an insert writes,
 * so it starts from the same recipes; a component the starters do not name keeps the preview's own inputs.
 */
export function starterPreviewDefaults(projectDirectory: string, files: readonly string[]): ComponentDefaults {
  assert(path.isAbsolute(projectDirectory), 'Starter preview defaults: the project directory is absolute');
  const catalog: DefaultComponent[] = [];
  for (const file of new Set(files)) {
    const entry = catalogEntry(projectDirectory, file);
    if (entry !== undefined) {
      catalog.push(entry);
    }
  }
  return starterDefaults(catalog);
}

/** The recipe `relative` (a project-relative component path) is previewed with, when the project gives it one. */
export function componentPreviewRecipe(projectDirectory: string, relative: string, config: ComponentDefaults): PreviewRecipe | undefined {
  assert(path.isAbsolute(projectDirectory), 'Preview recipe: the project directory is absolute');
  assert(!relative.startsWith('/'), 'Preview recipe: the component path is project-relative');
  if (config.components[relative] === undefined) {
    return undefined;
  }
  const catalog = recipeCatalog(projectDirectory, config, relative);
  const resolved = resolveComponentRecipeTree(relative, config, catalog);
  if (!resolved.ok) {
    return undefined;
  }
  // A default whose file is gone is left out: an import of it would fail the whole preview module.
  const present = withoutMissingAssets(resolved.value.recipe, (file) => fs.existsSync(path.join(projectDirectory, file))).node;
  const { recipe, code } = withStandIns(present);
  // The resolver measured the tree the recipe expands to; the walks here visit no more than the nodes beneath its root.
  const nodesBeneath = resolved.value.nodes - 1;
  const node = previewRecipeNode(recipe, nodesBeneath);
  if (node === undefined || !('component' in node)) {
    return undefined;
  }
  const files = [relative, ...recipeFiles(recipe, nodesBeneath).filter((file) => file !== relative)];
  assert(files.length <= resolved.value.nodes, 'Preview recipe: each rendered component is a node of the recipe');
  return { recipe, node, files, ...(code.values.length === 0 ? {} : { code }) };
}

/** The route module's source: its data as JSON, with each stand-in replaced by the expression it stands for. */
export function previewModuleSource(data: unknown, code: PreviewCode | undefined): string {
  let json = JSON.stringify(data);
  for (const [standIn, expression] of code?.values ?? []) {
    json = json.split(JSON.stringify(standIn)).join(`(${expression}\n)`);
  }
  return [...(code?.imports ?? []), `export default ${json};`].join('\n');
}

// The route's data is JSON, so an imported file or a list goes in as a string that stands for it until the module is written.
function withStandIns(root: ResolvedRecipe): { readonly recipe: ResolvedRecipe; readonly code: PreviewCode } {
  const bindings = new Map<string, string>();
  const values: (readonly [string, string])[] = [];
  const binding = (file: string): string => {
    const held = bindings.get(file) ?? `stackiDefaultAsset${bindings.size}`;
    bindings.set(file, held);
    return held;
  };
  // `assets` and `literals` are emptied, their values now being props.
  const stand = <N extends Exclude<ResolvedNode, { readonly literal: string }>>(node: N, depth: number): N => {
    assert(depth <= RECIPE_WALK_LIMITS.depthMax, 'Preview recipe: the walk follows the resolved nesting');
    const held = defaultAttributes(
      { ...(node.assets === undefined ? {} : { assets: node.assets }), ...(node.literals === undefined ? {} : { literals: node.literals }) },
      binding,
    ).map(([name, attribute]) => {
      // The expression and its files are in the stand-in, so a changed default changes the preview's cache key.
      const standIn = `stacki-default:${values.length}:${JSON.stringify([attribute.value, node.assets, node.literals])}`;
      values.push([standIn, attribute.value]);
      return [name, standIn] as const;
    });
    const content =
      node.content.kind === 'children'
        ? { kind: 'children' as const, children: node.content.children.map((child) => ('literal' in child ? child : stand(child, depth + 1))) }
        : node.content;
    return { ...node, props: { ...node.props, ...Object.fromEntries(held) }, content, assets: {}, literals: {} };
  };
  const recipe = stand(root, 0);
  const imports = [...bindings].map(([file, name]) => `import ${name} from ${JSON.stringify('/' + file)};`);
  return { recipe, code: { imports, values } };
}

type ResolvedBranch = Exclude<ResolvedNode, { readonly literal: string }>;

// A node being converted: its children converted so far, and the index of the next one to visit.
interface ConvertFrame {
  readonly node: ResolvedBranch;
  readonly children: PreviewRecipeNode[];
  next: number;
}

/**
 * The route's form of a resolved node, or undefined when a component's children fill more slots than the route has.
 * `nodesGiven` is how many nodes the producer built beneath the root (the resolver's expansion cap, or the count a
 * page instance was read with). The conversion iterates, so a page nested at any depth converts without growing the
 * call stack, and each node is entered once and left once, so the steps are bounded by the input, never by a fixed
 * page size (issue #127).
 */
export function previewRecipeNode(root: ResolvedNode, nodesGiven: number): PreviewRecipeNode | undefined {
  assert(Number.isSafeInteger(nodesGiven), 'Preview recipe: the node bound is an integer');
  assert(nodesGiven >= 0, 'Preview recipe: the node bound is not negative');
  if ('literal' in root) {
    return root;
  }
  const stack: ConvertFrame[] = [{ node: root, children: [], next: 0 }];
  // One step enters each node beneath the root, and one leaves each branch, the root included.
  const stepsMax = 2 * (nodesGiven + 1);
  let converted: PreviewRecipeNode | undefined;
  for (let step = 0; stack.length > 0; step++) {
    assert(step < stepsMax, 'Preview recipe: the conversion visits no more nodes than it was given');
    const frame = stack.at(-1);
    assert(frame !== undefined, 'Preview recipe: a frame is open');
    const child = frame.node.content.kind === 'children' ? frame.node.content.children[frame.next] : undefined;
    if (child === undefined) {
      stack.pop();
      const done = previewRecipeBranch(frame.node, frame.children);
      if (done === undefined) {
        return undefined;
      }
      const parent = stack.at(-1);
      if (parent === undefined) {
        converted = done;
      } else {
        parent.children.push(done);
      }
    } else {
      frame.next += 1;
      if ('literal' in child) {
        frame.children.push(child);
      } else {
        stack.push({ node: child, children: [], next: 0 });
      }
    }
  }
  assert(converted !== undefined, 'Preview recipe: the root was converted');
  return converted;
}

// One element or component in the route's form, given its children already converted.
function previewRecipeBranch(node: ResolvedBranch, children: readonly PreviewRecipeNode[]): PreviewRecipeNode | undefined {
  assert(node.content.kind === 'children' || children.length === 0, 'Preview recipe: only a node with children has converted children');
  if ('element' in node) {
    // The route renders elements by name. A Fragment or a built-in is a box that takes no part in the layout.
    const boxed = isFragmentTag(node.tag) || node.from !== undefined;
    const element = boxed ? node.element : (node.tag ?? node.element);
    const props = boxed ? { ...node.props, style: 'display: contents' } : node.props;
    if (node.content.kind === 'children') {
      return { element, props, content: { kind: 'children', children } };
    }
    return { element, props, content: node.content };
  }
  if (node.content.kind === 'children') {
    assert(children.length === node.content.children.length, 'Preview recipe: every child was converted');
    const slots = slotGroups(children);
    if (slots.length > RECIPE_LIMITS.slotsMax) {
      return undefined;
    }
    return { component: node.component, props: node.props, content: { kind: 'children', children: slots } };
  }
  return { component: node.component, props: node.props, content: node.content };
}

// Children in recipe order, grouped by the slot their `slot` prop names (`default` without one).
function slotGroups(children: readonly PreviewRecipeNode[]): readonly PreviewRecipeSlot[] {
  const groups = new Map<string, PreviewRecipeNode[]>();
  for (const child of children) {
    const name = slotOf(child);
    const group = groups.get(name);
    if (group === undefined) {
      groups.set(name, [child]);
    } else {
      group.push(child);
    }
  }
  const slots = [...groups].map(([name, nodes]) => ({ name, children: nodes }));
  assert(slots.reduce((total, slot) => total + slot.children.length, 0) === children.length, 'Preview recipe: every child is in one slot');
  return slots;
}

function slotOf(node: PreviewRecipeNode): string {
  if ('literal' in node) {
    return 'default';
  }
  const slot = node.props['slot'];
  return typeof slot === 'string' ? slot : 'default';
}

/**
 * The components a resolved recipe renders beneath its owner, in first-use order, each once. `nodesGiven` is how
 * many nodes the producer built beneath the owner: the resolver's expansion cap for a recipe, or the count a page
 * instance was read with. The walk visits each node once, so it visits at most that many; the bound comes from the
 * input, never from a fixed page size, because a page may be any size (issue #127).
 */
export function recipeFiles(recipe: ResolvedRecipe, nodesGiven: number): readonly string[] {
  assert(Number.isSafeInteger(nodesGiven), 'Preview recipe: the node bound is an integer');
  assert(nodesGiven >= 0, 'Preview recipe: the node bound is not negative');
  const files = new Set<string>();
  // A resolved recipe shares a component's own children wherever it is inserted; a shared list names the same files
  // each time, so it is walked once.
  const walked = new Set<readonly ResolvedNode[]>();
  const pending: ResolvedNode[] = recipe.content.kind === 'children' ? [...recipe.content.children] : [];
  for (let index = 0; index < pending.length; index++) {
    assert(index < nodesGiven, 'Preview recipe: the walk visits no more nodes than it was given');
    const node = pending[index];
    assert(node !== undefined, 'Preview recipe: a pending node exists');
    if ('literal' in node) {
      continue;
    }
    if ('component' in node) {
      files.add(node.component);
    }
    if (node.content.kind === 'children') {
      if (!walked.has(node.content.children)) {
        walked.add(node.content.children);
        pending.push(...node.content.children);
      }
    }
  }
  return [...files];
}

// The catalog the resolver checks slots against: the owner and every component a recipe names,
// read from their own source. A file that cannot be read is left out, and the resolver then
// reports the recipe as unresolved, which leaves the preview on its own inputs.
function recipeCatalog(projectDirectory: string, config: ComponentDefaults, owner: string): readonly DefaultComponent[] {
  const files = new Set<string>([owner]);
  let children = 0;
  for (const [file, recipe] of Object.entries(config.components)) {
    files.add(file);
    for (const child of recipe.children ?? []) {
      children += addChildFiles(child, files, 0);
    }
  }
  // Every file is the owner, a recipe's key or a stored child that names it: the catalog follows the stored recipes.
  assert(files.size <= Object.keys(config.components).length + children + 1, 'Preview recipe: each catalog file is named by the recipes');
  const catalog: DefaultComponent[] = [];
  for (const file of files) {
    const entry = catalogEntry(projectDirectory, file);
    if (entry !== undefined) {
      catalog.push(entry);
    }
  }
  return catalog;
}

// The stored children visited, `child` included: the recursion follows the stored nesting, the input's own depth.
function addChildFiles(child: RecipeChild, files: Set<string>, depth: number): number {
  assert(depth <= RECIPE_WALK_LIMITS.depthMax, 'Preview recipe: the walk follows the stored nesting');
  if ('literal' in child) {
    return 1;
  }
  if ('component' in child) {
    files.add(child.component);
  }
  let visited = 1;
  for (const nested of child.children ?? []) {
    visited += addChildFiles(nested, files, depth + 1);
  }
  return visited;
}

function catalogEntry(projectDirectory: string, file: string): DefaultComponent | undefined {
  const absolute = path.join(projectDirectory, file);
  assert(absolute.startsWith(projectDirectory), 'Preview recipe: a component path stays inside the project');
  let source: string;
  try {
    source = fs.readFileSync(absolute, 'utf8');
  } catch {
    return undefined;
  }
  return {
    file,
    name: path.basename(file, '.astro'),
    props: parsePropSchema(source).map((field) => field.name),
    slots: parseSlots(source),
    slotText: defaultSlotInline(source),
  };
}

/** What an expression child (`{text}`) shows: the page's value is out of reach, so a neutral line stands in. */
export const PREVIEW_EXPRESSION_TEXT = 'Lorem ipsum dolor sit amet';

const VOID_ELEMENTS: ReadonlySet<string> = new Set(['area', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr']);

interface MarkupFrame {
  /** Undefined for the root and for a `<Fragment>`, whose children belong to its parent. */
  readonly tag: string | undefined;
  readonly node: { readonly component: string } | { readonly element: string } | undefined;
  readonly props: Record<string, DefaultValue>;
  readonly children: ResolvedNode[];
}

/**
 * A page instance's children, read, and how many nodes the read built: an upper bound on the nodes in
 * `children`, every level counted, which bounds the walks that follow (recipeFiles, previewRecipeNode).
 */
export interface InstanceMarkup {
  readonly children: readonly ResolvedNode[];
  readonly nodeCount: number;
}

/**
 * A page instance's children as nodes the route renders: what the site shows inside the component
 * when the project gives it no recipe. Components resolve through the host file's imports; literal
 * attributes are kept and the rest dropped; an expression child becomes a neutral line of text; a
 * `<Fragment slot="x">` hands its slot to each child. Anything else (an unknown component, scripts,
 * mismatched tags) answers undefined, and the preview keeps its placeholder. Size is never a reason:
 * a page may hold any number of elements at any depth (issue #127), so every bound here is the markup's
 * own length.
 */
export function instanceMarkupNodes(markup: string, imports: ReadonlyArray<PreviewImport>): InstanceMarkup | undefined {
  const root: MarkupFrame = { tag: undefined, node: undefined, props: {}, children: [] };
  const stack: MarkupFrame[] = [root];
  // Every node built is counted once, where it is made; a slotted fragment re-parents nodes already counted.
  let nodeCount = 0;
  let position = 0;
  // Each pass consumes at least one character, so the loop ends within the markup's length.
  for (let pass = 0; position < markup.length; pass++) {
    assert(pass <= markup.length, 'Preview instance: the markup walk advances');
    const top = stack.at(-1);
    assert(top !== undefined, 'Preview instance: the root frame stays on the stack');
    if (markup.startsWith('<!--', position)) {
      const end = markup.indexOf('-->', position + 4);
      if (end < 0) {
        return undefined;
      }
      position = end + 3;
    } else if (markup.startsWith('</', position)) {
      const end = markup.indexOf('>', position);
      const name = end < 0 ? '' : markup.slice(position + 2, end).trim();
      if (stack.length < 2 || top.tag !== name) {
        return undefined;
      }
      stack.pop();
      const parent = stack.at(-1);
      assert(parent !== undefined, 'Preview instance: a closed tag has a parent');
      parent.children.push(...closeFrame(top));
      position = end + 1;
    } else if (markup.charAt(position) === '<' && /[A-Za-z]/.test(markup.charAt(position + 1))) {
      const tag = scanTag(markup, position);
      if (tag === undefined) {
        return undefined;
      }
      const frame = openFrame(tag.name, tag.attrs, imports);
      if (frame === undefined) {
        return undefined;
      }
      if (frame.node !== undefined) {
        nodeCount += 1;
      }
      if (tag.selfClose === '/' || VOID_ELEMENTS.has(tag.name)) {
        top.children.push(...closeFrame(frame));
      } else {
        // Each open frame consumed its tag's characters, so the stack never outgrows the markup.
        stack.push(frame);
        assert(stack.length <= markup.length, 'Preview instance: open tags are bounded by the markup');
      }
      position = tag.end;
    } else if (markup.charAt(position) === '{') {
      const end = expressionEnd(markup, position);
      if (end === undefined) {
        return undefined;
      }
      const expression = markup.slice(position + 1, end).trim();
      // A plain value reads as text on the page; a map or a condition would be markup we cannot see.
      if (/^[\w$.]+$/.test(expression)) {
        top.children.push({ literal: PREVIEW_EXPRESSION_TEXT });
        nodeCount += 1;
      }
      position = end + 1;
    } else {
      const next = nextMarkup(markup, position);
      const text = markup.slice(position, next).replace(/\s+/g, ' ');
      if (text.trim() !== '') {
        top.children.push({ literal: text.trim() });
        nodeCount += 1;
      }
      position = next;
    }
  }
  if (stack.length !== 1) {
    return undefined;
  }
  // Every node consumed at least one character of the markup.
  assert(nodeCount <= markup.length, 'Preview instance: nodes are bounded by the markup');
  assert(root.children.length <= nodeCount, 'Preview instance: the count covers the children');
  return { children: root.children, nodeCount };
}

function openFrame(name: string, attributes: string, imports: ReadonlyArray<PreviewImport>): MarkupFrame | undefined {
  if (name === 'script' || name === 'style') {
    return undefined;
  }
  const props: Record<string, DefaultValue> = { ...literalProps(attributes) };
  const slot = parseAttrs(attributes)['slot'];
  if (slot?.type === 'string') {
    props['slot'] = slot.value;
  }
  if (name === 'Fragment') {
    return { tag: name, node: undefined, props, children: [] };
  }
  if (/^[a-z][a-z0-9-]*$/.test(name)) {
    return { tag: name, node: { element: name }, props, children: [] };
  }
  const imported = imports.find((candidate) => candidate.name === name);
  if (imported === undefined) {
    return undefined;
  }
  return { tag: name, node: { component: imported.relative }, props, children: [] };
}

// A closed tag as the nodes it adds to its parent: one node, or a fragment's children with its slot.
function closeFrame(frame: MarkupFrame): readonly ResolvedNode[] {
  const content: ResolvedContent['content'] = frame.children.length === 0 ? { kind: 'empty' } : { kind: 'children', children: frame.children };
  if (frame.node === undefined) {
    const slot = frame.props['slot'];
    if (typeof slot !== 'string') {
      return frame.children;
    }
    // Text directly in a slotted fragment has no element to carry the slot, so it is left out.
    return frame.children.flatMap((child) => ('literal' in child ? [] : [{ ...child, props: { ...child.props, slot } }]));
  }
  if ('component' in frame.node) {
    return [{ component: frame.node.component, props: frame.props, content }];
  }
  return [{ element: frame.node.element, props: frame.props, content }];
}

/** The index of the `}` that closes the expression opening at `start`, counting nested braces. */
function expressionEnd(markup: string, start: number): number | undefined {
  let depth = 0;
  for (let index = start; index < markup.length; index++) {
    const character = markup.charAt(index);
    if (character === '{') {
      depth += 1;
    } else if (character === '}') {
      depth -= 1;
      if (depth === 0) {
        return index;
      }
    }
  }
  return undefined;
}

function nextMarkup(markup: string, from: number): number {
  const tag = markup.indexOf('<', from + 1);
  const expression = markup.indexOf('{', from + 1);
  const candidates = [tag, expression].filter((index) => index >= 0);
  return candidates.length === 0 ? markup.length : Math.min(...candidates);
}

/**
 * A page instance's children as the recipe the route renders, with the instance's literal props on the owner.
 * The walks over it are bounded by the counts the read produced, so a page of any size previews (issue #127).
 */
export function instancePreviewRecipe(relative: string, props: Readonly<Record<string, DefaultValue>>, markup: InstanceMarkup): PreviewRecipe | undefined {
  assert(!relative.startsWith('/'), 'Preview instance: the component path is project-relative');
  assert(markup.children.length <= markup.nodeCount, 'Preview instance: the node count covers the children');
  const { children } = markup;
  const recipe: ResolvedRecipe = { component: relative, props, content: children.length === 0 ? { kind: 'empty' } : { kind: 'children', children } };
  const node = previewRecipeNode(recipe, markup.nodeCount);
  if (node === undefined || !('component' in node)) {
    return undefined;
  }
  return { recipe, node, files: [relative, ...recipeFiles(recipe, markup.nodeCount).filter((file) => file !== relative)] };
}
