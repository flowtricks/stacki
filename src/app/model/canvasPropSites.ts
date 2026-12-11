// Where a component shows one of its props as text, read from its template:
// printed as `{heading}` (text), rendered as HTML with `set:html={heading}`
// (inline content the canvas format bar can mark up), or handed on as
// `<Title text={heading} />` and shown by the nested component. Each component
// is read once per catalog; nesting is followed a few levels.
//
// A component often shows a prop through something: a condition (`{heading &&
// <h2>…</h2>}`), a value worked out from it (`set:html={formatHeading(heading)}`,
// `<Heading text={heading.trim()} />`), or a loop over one (`{heading.split(" ")
// .map((word) => <span>{word}</span>)}`). A condition renders its content once,
// so it is read like any other markup. A worked-out value or a loop is still
// that prop's text on the canvas, but its words are not the prop's: such a site
// is `derived`, outlined on the element that shows it, and read-only there.
//
// The template prints the name the frontmatter reads a prop by, which is not
// always the prop's own: `const { text: propText = "…" } = Astro.props` prints
// `{propText}` for the prop `text`. Every printed name is turned back into its
// prop through that destructure before it is matched against the schema.

import type { Attr, ImportDecl } from '../../../shared/page/pageNode';
import type { ScanComponent } from '../../../shared/properties/projectScan';
import { assert } from '../../../shared/core/assert';
import { PLATFORM_LIMITS } from '../../../shared/core/limits';
import { componentReference } from './componentReference';
import { readPropsDestructure } from '../../editor/loopProps';

/**
 * A value worked out from a prop rather than the prop itself: the code that works it out, and the component file that
 * holds it, which a double click on the read-only text names.
 */
export interface DerivedFrom {
  readonly expression: string;
  readonly file: string;
}

/** One place a component shows one of its props, in its own file's canvas paths. */
export type PropTextSite =
  | {
      /** `{prop}` in an element's or nested component's content. */
      readonly kind: 'text';
      readonly prop: string;
      /** Present when the text is worked out from the prop: `path` is then the element that shows it. */
      readonly derived?: DerivedFrom | undefined;
      readonly path: string;
      readonly parent: string;
      readonly parentKind: 'element' | 'component';
      readonly tag: string;
      readonly siblings: readonly string[];
    }
  | {
      /**
       * `set:html={prop}`: the whole content of the element or component at `parent`. A component host is
       * a component that draws the element itself (`<Heading><Fragment set:html={heading} /></Heading>`,
       * or a dynamic tag, `<Tag set:html={heading} />`), so the frame finds its words by position.
       */
      readonly kind: 'html';
      readonly prop: string;
      readonly derived?: DerivedFrom | undefined;
      readonly path: string;
      readonly parent: string;
      readonly parentKind: 'element' | 'component';
      readonly tag: string;
    };

export interface PropSiteContext {
  readonly projectPath: string;
  readonly components: readonly ScanComponent[];
  /** The canvas path of a file, as the preview namespaces it (`src/components/X.astro`). */
  readonly relative: (file: string) => string;
  readonly read: (file: string) => Promise<ComponentSource | undefined>;
}

/**
 * The part of a parsed node the finder reads. The app's page nodes and
 * Studio's parser nodes both fit it, so one finder serves both editors.
 */
export interface PropNode {
  readonly id?: string | undefined;
  readonly kind: string;
  readonly name?: string | undefined;
  readonly value?: string | undefined;
  /** A loop's head, `features.map((feature) => (`: only `map` nodes have one. */
  readonly head?: string | undefined;
  readonly props?: Readonly<Record<string, Attr>> | undefined;
  readonly children?: readonly PropNode[] | undefined;
}

export interface ComponentSource {
  readonly nodes: readonly PropNode[];
  readonly imports: readonly ImportDecl[];
  /** The frontmatter's code after its imports, where `Astro.props` is destructured. */
  readonly extraFrontmatter: string;
}

/** The prop a template name reads, or undefined when it reads none. */
type PropOf = (local: string) => string | undefined;

/** The prop an expression shows, and whether it shows the prop itself or a value worked out from it. */
interface Shown {
  readonly prop: string;
  readonly derived: boolean;
}

export type InstanceNode = PropNode & {
  readonly kind: 'component';
  readonly id: string;
  readonly name: string;
};

// Components followed into, and sites kept per component.
const NESTING_MAX = 3;
export const SITES_MAX = PLATFORM_LIMITS.arrayLengthMax;
// Nodes whose content may render many times, or as the page's code decides.
export const REPEATS: readonly string[] = ['map', 'expr'];

/** Where each component shows its props, read once per reader. */
export function propSiteReader(context: PropSiteContext) {
  const known = new Map<string, Promise<PropTextSite[]>>();
  const sites = (component: ScanComponent, depth = 0): Promise<PropTextSite[]> => {
    if (depth > NESTING_MAX) {
      return Promise.resolve([]);
    }
    const kept = known.get(component.path);
    if (kept) {
      return kept;
    }
    const reading = readSites(component, depth, context, sites).catch(() => []);
    known.set(component.path, reading);
    return reading;
  };
  return sites;
}

async function readSites(
  component: ScanComponent,
  depth: number,
  context: PropSiteContext,
  inner: (component: ScanComponent, depth: number) => Promise<PropTextSite[]>,
): Promise<PropTextSite[]> {
  const source = await context.read(component.path);
  const props = new Set(component.schema?.map((field) => field.name) ?? []);
  if (!source || props.size === 0) {
    return [];
  }
  const propOf = propReader(source.extraFrontmatter, props);
  const derivedLocal = derivedLocals(source.extraFrontmatter, propOf);
  const imported = new Set(source.imports.map((declaration) => declaration.name));
  const rel = context.relative(component.path);
  const walked = templateNodes(source.nodes);
  const paths = new Map(walked.map(({ node, path }) => [node, `${rel}|${path}`]));
  const pathOf = (node: PropNode) => paths.get(node);
  const sites: PropTextSite[] = [];
  const derivedFrom = (expression: string): DerivedFrom => ({ expression: propName(expression), file: rel });
  for (const { node, parent } of walked) {
    const shown =
      printedSite(node, parent, { propOf, derivedLocal, pathOf, derivedFrom }) ??
      htmlSite(node, parent, { propOf, derivedLocal, pathOf, imported, derivedFrom }) ??
      loopSite(node, parent, { propOf, derivedLocal, pathOf, derivedFrom });
    if (shown) {
      sites.push(shown);
    }
    if (isInstance(node)) {
      sites.push(...(await handedOn(node, component, source, { propOf, derivedLocal, derivedFrom }, context, depth, inner)));
    }
  }
  assert(
    sites.every((site) => props.has(site.prop)),
    'Every site shows one of the props',
  );
  // A worked-out value is outlined only when it is text worked out from text (`heading.split(" ")`, `formatHeading(heading)`).
  // A loop over a list prop (`buttons.map(…)` in a ButtonWrapper) or anything an object prop drives is no text of the prop's:
  // its container gets no dashed outline, which says "type here" (docs/canvas-bound-text.md).
  const textProps = new Set((component.schema ?? []).filter((field) => TEXT_PROP_TYPES.includes(field.type)).map((field) => field.name));
  const shown = sites.filter((site) => site.derived === undefined || textProps.has(site.prop));
  assert(shown.length <= sites.length, 'Only sites are dropped, never added');
  return shown.slice(0, SITES_MAX);
}

// The prop types whose value is text: what a derived site may be worked out from.
const TEXT_PROP_TYPES: readonly string[] = ['string', 'enum', 'number'];

// Template names back to props: a destructured local reads its key, and a
// prop's own name reads it only when the destructure does not rename it (then
// that name is some other variable). Only the schema's props are answered.
function propReader(frontmatter: string, props: ReadonlySet<string>): PropOf {
  const entries = readPropsDestructure(frontmatter)?.entries ?? [];
  const locals = new Map(entries.map((entry) => [entry.local, entry.key]));
  const renamed = new Set(entries.filter((entry) => entry.local !== entry.key).map((entry) => entry.key));
  assert(locals.size <= entries.length, 'Each local names one destructure entry');
  return (local) => {
    const key = locals.get(local) ?? (renamed.has(local) ? undefined : local);
    return key !== undefined && props.has(key) ? key : undefined;
  };
}

interface SiteReading {
  readonly propOf: PropOf;
  /** The prop a frontmatter value is worked out from (`const title = heading.replace(…)` is `heading`'s), if exactly one. */
  readonly derivedLocal: PropOf;
  readonly pathOf: (node: PropNode) => string | undefined;
  readonly derivedFrom: (expression: string) => DerivedFrom;
}

// `{prop}` printed straight into an element or a nested component's content, or `{formatHeading(prop)}`, a value worked out from it.
function printedSite(node: PropNode, parent: PropNode | undefined, read: SiteReading): PropTextSite | undefined {
  const { pathOf } = read;
  // An expression with markup inside is a condition or a loop, read as markup or as a loop (loopSite).
  const printsMarkup = childrenOf(node).some((child) => child.kind === 'element' || child.kind === 'component');
  const shown = node.kind === 'expr' && !printsMarkup ? shownProp(node.value ?? '', read) : undefined;
  if (shown === undefined || !parent) {
    return undefined;
  }
  const prop = shown.prop;
  if (parent.kind !== 'element' && parent.kind !== 'component') {
    return undefined;
  }
  const path = pathOf(node);
  const parentPath = pathOf(parent);
  const siblings = childrenOf(parent)
    .filter((child) => !['text', 'expr', 'comment'].includes(child.kind))
    .map(pathOf);
  if (!path || !parentPath || siblings.some((sibling) => sibling === undefined)) {
    return undefined;
  }
  if (shown.derived) {
    // Words worked out from the prop are not the prop's words: the element that prints them is outlined, read-only.
    return {
      kind: 'text',
      prop,
      path: parentPath,
      parent: parentPath,
      parentKind: parent.kind,
      tag: parent.name ?? '',
      siblings: [],
      derived: read.derivedFrom(node.value ?? ''),
    };
  }
  return {
    kind: 'text',
    prop,
    path,
    parent: parentPath,
    parentKind: parent.kind,
    tag: parent.name ?? '',
    siblings: siblings.filter((sibling): sibling is string => sibling !== undefined),
  };
}

// `<h2 set:html={prop} />`, `<Fragment set:html={prop} />` as the only content
// of its element or of a component that draws the element (`<Heading>`), or a
// dynamic tag (`<Tag set:html={prop} />`, where `Tag` is a variable and not an
// import): the host's whole content is the prop's HTML.
function htmlSite(node: PropNode, parent: PropNode | undefined, read: SiteReading & { readonly imported: ReadonlySet<string> }): PropTextSite | undefined {
  const attr = 'props' in node ? node.props?.['set:html'] : undefined;
  const shown = attr?.type === 'expr' ? shownProp(attr.value, read) : undefined;
  if (shown === undefined || attr?.type !== 'expr') {
    return undefined;
  }
  const prop = shown.prop;
  const fragment = node.kind === 'component' && 'name' in node && node.name === 'Fragment';
  // A fragment in a named slot is placed by that slot, not by what holds it.
  if (fragment && 'props' in node && node.props?.['slot'] !== undefined) {
    return undefined;
  }
  // A component other than Fragment takes `set:html` as its own prop, unless it is a local variable: a dynamic tag.
  const dynamicTag = node.kind === 'component' && !fragment && typeof node.name === 'string' && !read.imported.has(node.name);
  const host = fragment ? parent : node;
  if (host === undefined || (host.kind !== 'element' && !(host.kind === 'component' && (fragment || dynamicTag)))) {
    return undefined;
  }
  if (fragment && childrenOf(host).some((child) => child !== node && child.kind !== 'text')) {
    return undefined;
  }
  // A component draws its own markup around the slot, so any words of the caller's beside the fragment would shift the position the frame counts text by.
  if (fragment && host.kind === 'component' && childrenOf(host).some((child) => child !== node && (child.value ?? '').trim() !== '')) {
    return undefined;
  }
  const path = read.pathOf(host);
  const nodePath = read.pathOf(node);
  if (path === undefined || nodePath === undefined) {
    return undefined;
  }
  const parentKind = host.kind === 'element' ? 'element' : 'component';
  if (shown.derived) {
    // HTML worked out from the prop (`set:html={formatHeading(heading)}`): the element it fills is outlined, read-only.
    return { kind: 'html', prop, path, parent: path, parentKind, tag: host.name ?? '', derived: read.derivedFrom(attr.value) };
  }
  return { kind: 'html', prop, path: nodePath, parent: path, parentKind, tag: host.name ?? '' };
}

// `{heading.split(" ").map((word) => <span>{word}</span>)}`: a loop over a value worked out from a prop prints that prop,
// one piece per item. The element that holds the loop is outlined, read-only: no one item's words are the prop's.
function loopSite(node: PropNode, parent: PropNode | undefined, read: SiteReading): PropTextSite | undefined {
  if (node.kind !== 'map' || parent === undefined) {
    return undefined;
  }
  if (parent.kind !== 'element' && parent.kind !== 'component') {
    return undefined;
  }
  const head = node.head ?? '';
  const source = head.slice(0, Math.max(head.lastIndexOf('.map'), 0));
  const shown = source === '' ? undefined : shownProp(source, read);
  const path = read.pathOf(parent);
  if (shown === undefined || path === undefined) {
    return undefined;
  }
  const parentKind = parent.kind === 'element' ? 'element' : 'component';
  return { kind: 'text', prop: shown.prop, path, parent: path, parentKind, tag: parent.name ?? '', siblings: [], derived: read.derivedFrom(source) };
}

// The names an expression reads that are not properties of something else (`a.b` reads `a`) nor inside a string.
const READ_NAME = /(?<![\w$.])[A-Za-z_$][\w$]*/g;
// Characters of an expression read for the props it uses: any length (AGENTS.md rule 11), each read once.
const SHOWN_EXPRESSION_CHARS_MAX = PLATFORM_LIMITS.stringUnitsMax;

/**
 * The prop an expression shows: the prop itself (`heading`), or a value worked out from exactly one prop
 * (`formatHeading(heading)`, `heading?.trim()`), which is `derived`. An expression reading two props, or none, shows neither.
 */
function shownProp(expression: string, read: Pick<SiteReading, 'propOf' | 'derivedLocal'>): Shown | undefined {
  const bare = propName(expression);
  const exact = read.propOf(bare);
  if (exact !== undefined) {
    return { prop: exact, derived: false };
  }
  const props = propsRead(bare, (name) => read.propOf(name) ?? read.derivedLocal(name));
  if (props === undefined) {
    return undefined;
  }
  if (props.size !== 1) {
    return undefined;
  }
  const [prop] = [...props];
  assert(prop !== undefined, 'shownProp: one prop was read');
  return { prop, derived: true };
}

// The props code reads, through `propOf`; undefined for code too long to be anyone's text.
function propsRead(code: string, propOf: PropOf): ReadonlySet<string> | undefined {
  if (code.length > SHOWN_EXPRESSION_CHARS_MAX) {
    return undefined;
  }
  // Quoted words are not names: `"heading"` in a call reads no prop.
  const unquoted = code.replace(/(["'`])(?:\\.|(?!\1)[^\\])*\1/g, '""');
  return new Set((unquoted.match(READ_NAME) ?? []).map(propOf).filter((prop): prop is string => prop !== undefined));
}

const LOCAL_DECLARATION = /(?:^|\n)[ \t]*(?:const|let)[ \t]+([A-Za-z_$][\w$]*)[ \t]*(?::[^=\n]+)?=(?!=)/g;

/**
 * The frontmatter values worked out from exactly one prop, by name: `const title = heading.includes("<em>") ? heading :
 * heading.replace(…)` is `heading`'s, so `set:html={title}` prints that prop's text. Read in order, so a value worked out
 * from another such value (`const shown = title.trim()`) is the same prop's. A value reading two props, or none, is nobody's.
 */
export function derivedLocals(frontmatter: string, propOf: PropOf): PropOf {
  // Every declaration is read, however many (AGENTS.md rule 11): the frontmatter's own length bounds the walk.
  const derived = new Map<string, string>();
  let count = 0;
  for (const match of frontmatter.matchAll(LOCAL_DECLARATION)) {
    count += 1;
    const name = match[1];
    const start = (match.index ?? 0) + match[0].length;
    const value = statementAt(frontmatter, start);
    if (name === undefined || value === undefined) {
      continue;
    }
    const props = propsRead(value, (read) => propOf(read) ?? derived.get(read));
    const [prop] = props === undefined ? [] : [...props];
    if (props?.size === 1 && prop !== undefined && propOf(name) === undefined) {
      derived.set(name, prop);
    }
  }
  assert(derived.size <= count, 'derivedLocals: one value at most per declaration');
  return (name) => derived.get(name);
}

// The value of a declaration from `start` to the end of its statement: a `;`, or a line break, outside brackets and strings,
// that no continuation (`?`, `:`, `.`, an operator) follows. Undefined when it runs past the bound or never closes.
function statementAt(text: string, start: number): string | undefined {
  let depth = 0;
  let quote: string | undefined;
  const end = Math.min(text.length, start + SHOWN_EXPRESSION_CHARS_MAX);
  for (let index = start; index < end; index += 1) {
    const char = text[index] ?? '';
    if (quote !== undefined) {
      if (char === '\\') {
        index += 1;
      } else if (char === quote) {
        quote = undefined;
      }
      continue;
    }
    if (char === '"' || char === "'" || char === '`') {
      quote = char;
    } else if ('([{'.includes(char)) {
      depth += 1;
    } else if (')]}'.includes(char)) {
      depth -= 1;
      if (depth < 0) {
        return undefined;
      }
    } else if (depth === 0 && char === ';') {
      return text.slice(start, index);
    } else if (depth === 0 && char === '\n' && !/^\s*[?:.+\-*/|&]/.test(text.slice(index + 1, index + 80))) {
      return text.slice(start, index);
    }
  }
  return end === text.length && depth === 0 ? text.slice(start, end) : undefined;
}

// `<Heading text={prop} />`: the nested component's own sites for `text`, set
// by this component's `prop`.
async function handedOn(
  node: InstanceNode,
  component: ScanComponent,
  source: ComponentSource,
  read: Pick<SiteReading, 'propOf' | 'derivedLocal' | 'derivedFrom'>,
  context: PropSiteContext,
  depth: number,
  inner: (component: ScanComponent, depth: number) => Promise<PropTextSite[]>,
): Promise<PropTextSite[]> {
  const handed = Object.entries(('props' in node ? node.props : undefined) ?? {}).flatMap(([name, attr]) => {
    const shown = attr.type === 'expr' ? shownProp(attr.value, read) : undefined;
    return shown === undefined || attr.type !== 'expr' ? [] : [{ name, prop: shown.prop, derived: shown.derived ? read.derivedFrom(attr.value) : undefined }];
  });
  if (handed.length === 0) {
    return [];
  }
  const nested = componentReference({
    name: node.name,
    project: context.projectPath,
    file: component.path,
    imports: source.imports,
    components: context.components,
  });
  if (!nested || nested.origin?.kind === 'package') {
    return [];
  }
  const sites = await inner(nested, depth + 1);
  // A value worked out on the way (`text={heading.trim()}`) makes every site it reaches read-only, outlined on its element.
  return handed.flatMap(({ name, prop, derived }) =>
    sites
      .filter((site) => site.prop === name)
      .map((site) => (derived === undefined || site.derived !== undefined ? { ...site, prop } : derivedSite(site, prop, derived))),
  );
}

// A nested site reached through a worked-out value: the element that shows it, read-only.
function derivedSite(site: PropTextSite, prop: string, derived: DerivedFrom): PropTextSite {
  if (site.kind === 'html') {
    return { ...site, prop, path: site.parent, derived };
  }
  return { ...site, prop, path: site.parent, siblings: [], derived };
}

// A component's template, each node with its parent and its tree path — the
// child indexes from the root, `0.0.1`, as the canvas markers name it — outside
// loops and expressions.
function templateNodes(nodes: readonly PropNode[]) {
  type Walked = {
    readonly node: PropNode;
    readonly parent: PropNode | undefined;
    readonly path: string;
  };
  const queue: Walked[] = nodes.map((node, at) => ({ node, parent: undefined, path: String(at) }));
  const out: Walked[] = [];
  for (let index = 0; index < queue.length && index < 10_000; index++) {
    const entry = queue[index];
    if (!entry) {
      continue;
    }
    out.push(entry);
    const children = childrenOf(entry.node).map((child, at) => ({
      node: child,
      parent: entry.node,
      path: `${entry.path}.${at}`,
    }));
    // A loop's children are named, so their siblings and parents resolve, but
    // nothing inside them is walked further: they render once per item. A
    // condition (`{heading && <h2>…</h2>}`, a ternary) renders its content at
    // most once, so it is walked like any other markup.
    queue.push(...(REPEATS.includes(entry.node.kind) && !isCondition(entry.node) ? [] : children));
  }
  return out;
}

// An expression that renders markup at most once: a condition or a ternary, not a loop written as an expression.
function isCondition(node: PropNode): boolean {
  if (node.kind !== 'expr') {
    return false;
  }
  if (/\.(?:map|flatMap|forEach)\s*\(/.test(node.value ?? '')) {
    return false;
  }
  return childrenOf(node).some((child) => child.kind === 'element' || child.kind === 'component');
}

// `{headingText}` or `headingText`: the bare name an expression prints.
export function propName(expression: string): string {
  const bare = expression.trim();
  const inner = bare.startsWith('{') && bare.endsWith('}') ? bare.slice(1, -1) : bare;
  return inner.trim();
}

export function isInstance(node: PropNode): node is InstanceNode {
  return node.kind === 'component' && Boolean(node.id) && typeof node.name === 'string';
}

export function childrenOf(node: PropNode): readonly PropNode[] {
  return node.children ?? [];
}
