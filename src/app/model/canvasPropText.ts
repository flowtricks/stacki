// Text a component prop sets, editable on the canvas like any other text. On
// the page it is the instance's `heading="…"`; in the component it is printed
// as `{heading}` or rendered as HTML with `set:html={heading}` (canvasPropSites.ts).
// Typing writes that attribute on this instance only, through the props
// panel's own prop edit — or adds it, when the instance showed the default.
// HTML content is edited as the Content field edits inline content: one text
// run at a time, with the canvas format bar, and saved back as HTML.

import type { CanvasBoundText, CanvasTextEdit } from '../../features/preview/canvasTextSource';
import type { CanvasTextDocument } from '../../features/preview/useCanvasText';
import { CANVAS_TEXT_LIMIT } from '../../../shared/properties/canvasText';
import type { Attr, ImportDecl } from '../../../shared/page/pageNode';
import type { ScanComponent } from '../../../shared/properties/projectScan';
import { assert } from '../../../shared/core/assert';
import { componentReference } from './componentReference';
import { canvasSpreadProp, instanceSpreads } from './canvasPropSpread';
import type { AttributePlacement } from '../../../shared/engine/intent';
import type { BoundCollectionProps, BoundPropText } from './canvasBoundText';
import { leavesCopiesOut, loopCombinations, type ListCounter, type LoopHead } from './canvasBoundSites';
import { boundLoopOf, expressionInLoops, parseBoundPath, type BoundTextBlock } from '../../editor/boundText';
import {
  REPEATS,
  SITES_MAX,
  childrenOf,
  isInstance,
  propSiteReader,
  type InstanceNode,
  type PropNode,
  type PropSiteContext,
  type PropTextSite,
} from './canvasPropSites';
import { domToNodes, isInlineOnly, nodesToHtml } from '../../features/props/richContentModel';
import type { InlineNode } from '../../features/props/richContentModel';
import { formatInlineSelection, inlineStatesAt, inlineWithValue } from './canvasTextFormat';

export { propName, type ComponentSource } from './canvasPropSites';

export interface PropTextContext extends PropSiteContext {
  /** The canvas badge for this text, already in the person's language: "Component text · this instance". */
  readonly label: string;
  /** The open page's file, against which its imports resolve. */
  readonly file: string;
  readonly nodes: readonly PropNode[];
  readonly imports: readonly ImportDecl[];
  /** The page's frontmatter after its imports: what an instance's spreads are read against. Absent, their values are not known. */
  readonly frontmatter?: string | undefined;
  readonly setProp: (nodeId: string, prop: string, value: Attr, placement?: AttributePlacement) => void;
  /**
   * Follows a prop the page sets to a binding (`body={aiCallout1.body}`) to the
   * string it comes from: typing then writes that source, as the same words
   * printed on the page directly would (canvasBoundText.ts). Absent: such a
   * prop is the page's code and stays as it is.
   */
  readonly bound?: ((expression: string) => Promise<BoundPropText | undefined>) | undefined;
  /**
   * Counts the items of the list literal a loop reads, so a prop an instance in a loop sets from its item
   * (`heading={feature.text}`) is followed item by item to the string each copy prints. Absent: such a prop
   * stays the page's code and is named as filled in from a loop.
   */
  readonly boundList?: ListCounter | undefined;
  /** The entries of the content collection a loop reads, for a prop set from an entry's field (`heading={post.data.title}`). */
  readonly boundCollection?: ((loops: readonly LoopHead[], expression: string) => Promise<BoundCollectionProps | undefined>) | undefined;
}

// Instances considered per page, and edits kept from them. A real page nests its components deeply
// (the Lumos example page has hundreds before its first Card), and instances are read in tree order,
// so a small instance bound hid every component below the first few levels: the cap is on the edits
// the catalog can hold (CANVAS_TARGET_LIMIT), not on how many instances come first.
const INSTANCES_MAX = 4_000;
const EDITS_MAX = 1_000;

export async function canvasPropEdits(document: CanvasTextDocument, context: PropTextContext): Promise<CanvasTextEdit[]> {
  const sites = propSiteReader(context);
  const edits: CanvasTextEdit[] = [];
  for (const { instance, repeated, loops, ordered } of pageInstances(context.nodes).slice(0, INSTANCES_MAX)) {
    if (edits.length >= EDITS_MAX) {
      break;
    }
    const component = componentReference({
      name: instance.name,
      project: context.projectPath,
      file: context.file,
      imports: context.imports,
      components: context.components,
    });
    const scope = document.pathFor(instance.id);
    if (!component || component.origin?.kind === 'package' || !scope) {
      continue;
    }
    const spreads = instanceSpreads(instance, context);
    for (const site of await sites(component)) {
      const spread = canvasSpreadProp(spreads, site.prop, { repeated });
      if (spread.kind === 'unknown') {
        continue;
      }
      if (site.derived !== undefined) {
        // A value worked out from the prop: outlined as the prop's text, and named, never written.
        edits.push(boundPropEdit({ instance, site, followed: derivedText(site.derived), scope, label: context.label }));
        continue;
      }
      if (repeated) {
        edits.push(...(await loopedEdits({ instance, site, loops, ordered, scope, context })));
        continue;
      }
      // Words a spread passes stand in the attribute's place, which the spread beats or the tag does not write.
      const followed = spread.kind === 'words' ? undefined : await followedBinding(instance, site, context);
      if (followed !== undefined) {
        edits.push(boundPropEdit({ instance, site, followed, scope, label: context.label }));
        continue;
      }
      const value = spread.kind === 'words' ? (usable(spread.value) ? spread.value : undefined) : shownValue(instance, component, site.prop);
      if (value === undefined) {
        continue;
      }
      const shown = { instance, site, value, scope, setProp: placedSetProp(context.setProp, spread.placement), label: context.label };
      edits.push(...(site.kind === 'text' ? [textEdit(shown, site)] : htmlEdits(shown, site)));
    }
  }
  assert(edits.length <= EDITS_MAX + SITES_MAX * 8, 'Prop text stays within its bounds');
  return edits;
}

// The canvas's write, standing where the instance's spreads let it take effect.
function placedSetProp(setProp: PropTextContext['setProp'], placement: AttributePlacement | undefined): PropTextContext['setProp'] {
  return placement === undefined ? setProp : (nodeId, prop, value) => setProp(nodeId, prop, value, placement);
}

// A prop an instance inside a loop sets to an expression (`heading={feature.text}`). Each copy prints its own item's words, so
// the loop is walked item by item: copy 2 of `features` is `features[2].text`, followed to the string literal it comes from like
// any other binding, and offered as its own text (the key carries the item, `~2`). The canvas finds a copy by its words, so the
// whole prop is offered only when every item leads to a plain string and no two items print the same words; otherwise it stays
// one refused text that names why, and nothing is written. A literal in a loop stays no target (its one attribute would stand
// for every copy), and a loop the walk cannot read is named as such.
async function loopedEdits(looped: {
  readonly instance: InstanceNode;
  readonly site: PropTextSite;
  readonly loops: readonly LoopHead[] | undefined;
  /** Copy N is item N: the loops are read as written and nothing between them and the instance can leave a copy out. */
  readonly ordered: boolean;
  readonly scope: string;
  readonly context: PropTextContext;
}): Promise<CanvasTextEdit[]> {
  const { instance, site, loops, scope, context } = looped;
  const attr = 'props' in instance ? instance.props?.[site.prop] : undefined;
  if (attr?.type !== 'expr') {
    return [];
  }
  assert(attr.value.trim() !== '', 'An expression prop names its expression');
  const shown = { instance, site, scope, label: context.label };
  const refuse = (block: BoundTextBlock | undefined) => [boundPropEdit({ ...shown, followed: blockedLoopText(attr.value, block) })];
  const parsed = parseBoundPath(attr.value);
  if (loops === undefined || context.bound === undefined || context.boundList === undefined || parsed === undefined) {
    return refuse(undefined);
  }
  if (!loops.some((loop) => loop.item === parsed.root)) {
    // The same string in every pass: one source stands for every copy, and typing in any copy writes it.
    const followed = await followedBinding(instance, site, context);
    return followed === undefined ? refuse(undefined) : [boundPropEdit({ ...shown, followed })];
  }
  const collected = await context.boundCollection?.(loops, attr.value);
  if (collected?.kind === 'duplicate') {
    return refuse({ reason: 'duplicate', file: collected.file, detail: 'Several entries print the same words.' });
  }
  if (collected?.kind === 'items') {
    const items = collected.items.map(({ suffix, followed }) => ({ suffix, followed: site.kind === 'html' ? htmlFollowed(followed) : followed }));
    const markup = items.find((item) => item.followed.bound.kind === 'blocked');
    if (markup?.followed.bound.kind === 'blocked') {
      return refuse(blockOf(markup.followed.bound));
    }
    return items.map(({ suffix, followed }) => {
      const edit = boundPropEdit({ ...shown, followed });
      return { ...edit, target: { ...edit.target, key: `${edit.target.key}${suffix}` } };
    });
  }
  const { combinations, failure } = await loopCombinations(context.boundList, loops, EDITS_MAX);
  if (combinations.length === 0) {
    return refuse(failure);
  }
  if (looped.ordered && failure === undefined && combinations.length < EDITS_MAX && loops.every((loop) => loop.exact)) {
    return orderedCopies({ ...shown, expression: attr.value, combinations, context });
  }
  const items: { readonly suffix: string; readonly followed: BoundPropText }[] = [];
  for (const combination of combinations) {
    const followed = await followedBinding(instance, site, context, expressionInLoops(attr.value, combination));
    if (followed === undefined || followed.bound.kind === 'blocked') {
      return refuse(followed?.bound.kind === 'blocked' ? blockOf(followed.bound) : failure);
    }
    items.push({ suffix: combination.map((loop) => `~${loop.index}`).join(''), followed });
  }
  const words = new Set(items.map((item) => item.followed.value.trim()));
  if (words.size < items.length) {
    return refuse({ reason: 'duplicate', file: '', detail: 'Several items print the same words.' });
  }
  assert(items.length > 0, 'A looped prop with a source offers an item');
  return items.map(({ suffix, followed }) => {
    const edit = boundPropEdit({ ...shown, followed });
    return { ...edit, target: { ...edit.target, key: `${edit.target.key}${suffix}` } };
  });
}

// Copy N of an ordered loop is item N, so each field of each copy is its own text: it is written alone when it leads to one plain
// string, and refused alone when it does not. A literal that several copies print (a const the items point at) is a value used by
// other items, so writing it would change them too: those copies are refused as shared. Repeated words are no problem here:
// the copy's position says which item is meant, not its words.
async function orderedCopies(copies: {
  readonly instance: InstanceNode;
  readonly site: PropTextSite;
  readonly scope: string;
  readonly label: string;
  readonly expression: string;
  readonly combinations: readonly (readonly { readonly item: string; readonly list: string; readonly index: number }[])[];
  readonly context: PropTextContext;
}): Promise<CanvasTextEdit[]> {
  const { instance, site, scope, label, expression, combinations, context } = copies;
  const followed: { readonly path: string; readonly suffix: string; readonly text: BoundPropText | undefined }[] = [];
  for (const combination of combinations) {
    const path = expressionInLoops(expression, combination);
    followed.push({ path, suffix: combination.map((loop) => `~${loop.index}`).join(''), text: await followedBinding(instance, site, context, path) });
  }
  const uses = new Map<string, number>();
  for (const { text } of followed) {
    if (text?.source !== undefined) {
      uses.set(text.source, (uses.get(text.source) ?? 0) + 1);
    }
  }
  const edits: CanvasTextEdit[] = [];
  for (const [index, { path, suffix, text }] of followed.entries()) {
    if (text === undefined) {
      continue;
    }
    const shared = text.source !== undefined && (uses.get(text.source) ?? 0) > 1;
    const result: BoundPropText = shared
      ? blockedLoopText(path, { reason: 'shared', file: text.bound.file, detail: 'Other items print this same value.' })
      : text;
    const edit = boundPropEdit({ instance, site, followed: result, scope, label });
    edits.push({ ...edit, target: { ...edit.target, key: `${edit.target.key}${suffix}`, copy: { path: scope, index, of: followed.length } } });
  }
  return edits;
}

// The refusal a double click names, as the block it was raised from.
function blockOf(bound: Extract<CanvasBoundText, { readonly kind: 'blocked' }>): BoundTextBlock {
  return {
    reason: bound.reason,
    file: bound.file,
    detail: 'The text is not a string the editor can write.',
    ...(bound.line === undefined ? {} : { line: bound.line }),
    ...(bound.name === undefined ? {} : { name: bound.name }),
  };
}

// A looped prop that leads to no string a write could replace. The reasons that tell the person where to go are kept; any
// other (a list the editor could not count, a module it could not read) is named as a loop, as the page's code.
const NAMED_REASONS: readonly BoundTextBlock['reason'][] = [
  'call',
  'computed',
  'concatenation',
  'mutable',
  'template',
  'multiline',
  'ambiguous',
  'not-text',
  'duplicate',
  'shared',
];
function blockedLoopText(expression: string, block: BoundTextBlock | undefined): BoundPropText {
  const named = block !== undefined && NAMED_REASONS.includes(block.reason);
  return {
    value: '',
    bound: {
      kind: 'blocked',
      expression,
      file: named ? block.file : '',
      reason: named ? block.reason : 'loop',
      ...(named && block.line !== undefined ? { line: block.line } : {}),
      ...(named && block.name !== undefined ? { name: block.name } : {}),
    },
    apply: () => Promise.reject(new Error('Text from a loop is edited in its source')),
  };
}

// A prop the page sets to a binding: the string it leads to (typing writes there), or why it leads to none (the double click names the file to edit).
async function followedBinding(instance: InstanceNode, site: PropTextSite, context: PropTextContext, expression?: string): Promise<BoundPropText | undefined> {
  const attr = 'props' in instance ? instance.props?.[site.prop] : undefined;
  if (attr?.type !== 'expr' || context.bound === undefined) {
    return undefined;
  }
  const followed = await context.bound(expression ?? attr.value);
  return followed === undefined || site.kind !== 'html' ? followed : htmlFollowed(followed);
}

function htmlFollowed(followed: BoundPropText): BoundPropText {
  // HTML printed from data: a string with no markup of its own is one text run, written back as the words typed
  // (escaped, as the page prints it as HTML). Markup in the data is the source's to edit, so it is named, never written.
  const { bound } = followed;
  if (bound.kind === 'source' && !/[<&]/.test(followed.value)) {
    return { ...followed, apply: (typed) => followed.apply(escapedHTML(typed)) };
  }
  return {
    value: '',
    ...(followed.source === undefined ? {} : { source: followed.source }),
    bound: bound.kind === 'source' ? { kind: 'blocked', expression: bound.expression, file: bound.file, reason: 'computed' } : bound,
    apply: () => Promise.reject(new Error('HTML from data is edited in its source')),
  };
}

// Text a component works out from a prop (`formatHeading(heading)`): the code that works it out is where it changes.
function derivedText(derived: NonNullable<PropTextSite['derived']>): BoundPropText {
  return {
    value: '',
    bound: { kind: 'blocked', expression: derived.expression, file: derived.file, reason: 'computed' },
    apply: () => Promise.reject(new Error('Text worked out from a prop is edited in its component')),
  };
}

// Words as the HTML a page prints them as: no tag or entity is typed by accident.
function escapedHTML(value: string): string {
  return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

// `{prop}` printed from `prop={aiCallout1.body}`: the words belong to the source the binding names, so typing writes there and not to the attribute.
function boundPropEdit(shown: {
  readonly instance: InstanceNode;
  readonly site: PropTextSite;
  readonly followed: BoundPropText;
  readonly scope: string;
  readonly label: string;
}): CanvasTextEdit {
  const { instance, site, followed, scope } = shown;
  // HTML from data that can be written is its one text run, found by position as an HTML prop's runs are.
  const run = site.kind === 'html' && followed.bound.kind === 'source';
  const path = run ? `${site.parent}#0` : site.path;
  return {
    target: {
      kind: site.parentKind,
      key: `prop:${instance.id}:${site.prop}:${path}`,
      path,
      parent: site.parent,
      value: followed.value,
      label: shown.label,
      tag: site.tag,
      siblings: site.kind === 'text' ? site.siblings : [],
      nested: false,
      scope,
      from: 'prop',
      ...(run ? { segment: 0 } : {}),
    },
    bound: followed.bound,
    apply: (typed) => followed.apply(typed),
  };
}

interface ShownProp {
  readonly instance: InstanceNode;
  readonly site: PropTextSite;
  readonly value: string;
  readonly scope: string;
  readonly setProp: PropTextContext['setProp'];
  readonly label: string;
}

// `{prop}`: the editor holds the rendered words with the template's whitespace
// around them; the attribute holds the words alone.
function textEdit(shown: ShownProp, site: PropTextSite & { readonly kind: 'text' }) {
  const { instance, value, scope } = shown;
  const save = (typed: string) => typed.trim();
  return {
    target: {
      kind: site.parentKind,
      key: `prop:${instance.id}:${site.prop}:${site.path}`,
      path: site.path,
      parent: site.parent,
      value,
      label: shown.label,
      tag: site.tag,
      siblings: site.siblings,
      nested: false,
      scope,
      from: 'prop',
    },
    prop: { nodeID: instance.id, name: site.prop, value: save },
    apply: async (typed: string) => {
      // Unchanged words write nothing, so an edit that only looked adds no attribute.
      if (save(typed) !== value) {
        shown.setProp(instance.id, site.prop, { type: 'string', value: save(typed) });
      }
    },
  } satisfies CanvasTextEdit;
}

// `set:html={prop}`: each text run of the prop's inline HTML is its own text,
// found by position, formatted with the canvas bar and saved back as HTML.
function htmlEdits(shown: ShownProp, site: PropTextSite & { readonly kind: 'html' }): CanvasTextEdit[] {
  const children = inlineContent(shown.value);
  if (!children) {
    return [];
  }
  const { instance, scope } = shown;
  const before = nodesToHtml(children);
  const write = (html: string) => {
    if (html !== before) {
      shown.setProp(instance.id, site.prop, { type: 'string', value: html });
    }
  };
  return textRuns(children).flatMap(({ trail, value }, segment) => {
    if (value.trim() === '') {
      return [];
    }
    // A component that draws the element puts its own template whitespace around the slot (the line breaks of
    // `<Fragment set:html={content} />` on a line of its own): those are not the prop's words, so the prop keeps the
    // whitespace it had and only the words change.
    const own = site.parentKind === 'component' ? { lead: /^\s*/.exec(value)?.[0] ?? '', tail: /\s*$/.exec(value)?.[0] ?? '' } : undefined;
    const settled = (typed: string) => (own === undefined ? typed : `${own.lead}${typed.trim()}${own.tail}`);
    const typedHTML = (typed: string) => nodesToHtml(inlineWithValue(children, trail, settled(typed)));
    const path = `${site.parent}#${segment}`;
    const edit: CanvasTextEdit = {
      target: {
        kind: site.parentKind,
        key: `prop:${instance.id}:${site.prop}:${path}`,
        path,
        parent: site.parent,
        value,
        label: shown.label,
        tag: site.tag,
        siblings: [],
        nested: trail.length > 1,
        scope,
        from: 'prop',
        segment,
      },
      prop: { nodeID: instance.id, name: site.prop, value: typedHTML },
      apply: async (typed) => write(typedHTML(typed)),
      format: {
        states: () => inlineStatesAt(children, trail),
        apply: (selection, action) => {
          const typed = inlineWithValue(children, trail, selection.value);
          const next = formatInlineSelection(typed, { ...selection, trail }, action);
          if (next) {
            write(nodesToHtml(next));
          }
          return next !== undefined;
        },
      },
    };
    return [edit];
  });
}

// A prop's HTML as the Content field's inline nodes, or undefined when it is
// more than inline content (blocks, scripts) and so not editable as text here.
function inlineContent(html: string): readonly InlineNode[] | undefined {
  const host = document.createElement('div');
  host.innerHTML = html;
  const nodes = domToNodes(host);
  return isInlineOnly(nodes) ? nodes : undefined;
}

// Every text node of inline content, in document order, with its way down.
// A stack of pending lists, each read from its next index, so nothing is reordered.
function textRuns(children: readonly InlineNode[]) {
  const runs: { readonly trail: readonly number[]; readonly value: string }[] = [];
  const stack: {
    readonly list: readonly InlineNode[];
    readonly trail: readonly number[];
    at: number;
  }[] = [{ list: children, trail: [], at: 0 }];
  for (let visited = 0; stack.length > 0 && visited < CANVAS_TEXT_LIMIT; visited++) {
    const level = stack[stack.length - 1];
    assert(level !== undefined, 'A pending inline list exists');
    const node = level.list[level.at];
    if (node === undefined) {
      stack.pop();
      continue;
    }
    const trail = [...level.trail, level.at];
    level.at += 1;
    if (node.kind === 'text') {
      runs.push({ trail, value: node.value });
    } else if (node.kind === 'element') {
      stack.push({ list: node.children ?? [], trail, at: 0 });
    }
  }
  return runs;
}

// The page's component instances that can be marked. `repeated` ones sit inside a loop (`posts.map(...)`), where one attribute
// stands for many copies: they offer no edit of their own, only the marks of the props bound to data. Instances inside any other
// expression (`{show && <X />}`) are the page's code and stay out, as before.
function pageInstances(
  nodes: readonly PropNode[],
): { readonly instance: InstanceNode; readonly repeated: boolean; readonly loops: readonly LoopHead[] | undefined; readonly ordered: boolean }[] {
  type Place = 'once' | 'loop' | 'code';
  // `loops` are the loops around a node, outermost first; undefined once one of them reads code the walk cannot follow.
  type Around = readonly LoopHead[] | undefined;
  const found: { readonly instance: InstanceNode; readonly repeated: boolean; readonly loops: Around; readonly ordered: boolean }[] = [];
  const queue: { readonly node: PropNode; readonly place: Place; readonly loops: Around; readonly ordered: boolean }[] = nodes.map((node) => ({
    node,
    place: 'once',
    loops: [],
    ordered: true,
  }));
  for (let index = 0; index < queue.length && index < 10_000; index++) {
    const entry = queue[index];
    if (!entry) {
      continue;
    }
    if (isInstance(entry.node) && entry.place !== 'code') {
      found.push({ instance: entry.node, repeated: entry.place === 'loop', loops: entry.loops, ordered: entry.ordered });
    }
    // A loop wins over the code around it: its copies print whatever sits inside.
    const place: Place = entry.node.kind === 'map' || entry.place === 'loop' ? 'loop' : REPEATS.includes(entry.node.kind) ? 'code' : entry.place;
    const own = entry.node.kind === 'map' ? boundLoopOf(entry.node.head ?? '') : undefined;
    const loops: Around =
      entry.loops === undefined || (entry.node.kind === 'map' && own === undefined) ? undefined : own === undefined ? entry.loops : [...entry.loops, own];
    const ordered = entry.ordered && !leavesCopiesOut(entry.node, entry.loops);
    queue.push(...childrenOf(entry.node).map((node) => ({ node, place, loops, ordered })));
  }
  return found;
}

// The text an instance shows for a prop: its own string attribute, or, when it
// sets none, the component's string default. An expression is the page's code.
function shownValue(instance: InstanceNode, component: ScanComponent, prop: string): string | undefined {
  const attr = 'props' in instance ? instance.props?.[prop] : undefined;
  if (attr !== undefined) {
    return attr.type === 'string' && usable(attr.value) ? attr.value : undefined;
  }
  const fallback = component.schema?.find((field) => field.name === prop)?.default;
  return typeof fallback === 'string' && usable(fallback) ? fallback : undefined;
}

function usable(value: string): boolean {
  return value.trim() !== '' && value.length <= CANVAS_TEXT_LIMIT;
}
