// Which of a component's `set:html` props land where only inline content is valid (shared/page/htmlContentModel.ts):
// `<h1 class="hero_title" set:html={title} />` makes `title` inline, `<div set:html={body} />` leaves `body` block.
// Read from the component's parsed template, the same parse the editor opens it with, so an attribute value holding
// `>` or a nested expression cannot shift a tag. Each element or `<Fragment set:html>` that sets a prop's HTML is one
// use; the host is the element itself, or for a fragment the element around it. A prop used in several places is
// inline when any use is (combinedContentModel).
//
// What is not followed, and so keeps the full editor: a prop handed to another component (`<Title text={title} />`),
// a dynamic tag (`<Tag set:html={title} />`, whose tag an instance may change), and a template the parser cannot read.
// Printed text (`{title}`) never constrains HTML: Astro escapes it, so its host is not read either.
import { assert } from '../../shared/core/assert';
import { LIMITS } from '../../shared/core/limits';
import { combinedContentModel, hostContentModel, HOST_ANCESTRY_MAX, INLINE_HTML_PROPS_MAX, type HtmlContentModel } from '../../shared/page/htmlContentModel';
import type { Attr } from '../../shared/page/pageNode';
import { destructuredProp, htmlPropsOf, propsDestructureOf } from './astroComponentApi';
import { parsePage } from './astroParser';

/** The part of a parsed node the walk reads. */
interface HostNode {
  readonly kind: string;
  readonly name?: string | undefined;
  readonly props?: Readonly<Record<string, Attr>> | undefined;
  readonly children?: readonly HostNode[] | undefined;
}

/** The props of `htmlPropsOf` whose HTML some use writes into phrasing content, in the order htmlPropsOf gives. */
export function inlineHtmlPropsOf(source: string): string[] {
  const htmlProps = htmlPropsOf(source);
  if (htmlProps.length === 0) {
    return [];
  }
  const parsed = parsePage(source);
  if (!parsed.editable) {
    return [];
  }
  const destructured = propsDestructureOf(source);
  const uses = htmlPropUses(parsed.model.nodes, (local) => destructuredProp(destructured, local));
  const inline = htmlProps.filter((prop) => combinedContentModel(uses.get(prop) ?? []) === 'inline');
  assert(inline.length <= INLINE_HTML_PROPS_MAX, 'inlineHtmlPropsOf: at most as many as the props set as HTML');
  assert(
    inline.every((prop) => htmlProps.includes(prop)),
    'inlineHtmlPropsOf: only props the template sets as HTML',
  );
  return inline;
}

/** Each prop's uses, by the content model of the place each one writes its HTML into. */
export function htmlPropUses(nodes: readonly HostNode[], propOf: (local: string) => string | undefined): ReadonlyMap<string, readonly HtmlContentModel[]> {
  const uses = new Map<string, HtmlContentModel[]>();
  // Depth first, each node with the tag names above it, nearest first.
  const stack: { readonly node: HostNode; readonly ancestry: readonly string[] }[] = nodes.map((node) => ({ node, ancestry: [] }));
  let visited = 0;
  while (stack.length > 0) {
    visited += 1;
    if (visited > LIMITS.treeNodesMax) {
      // A template larger than any page the editor opens: what was read so far stands, the rest keeps the full editor.
      break;
    }
    const entry = stack.pop();
    assert(entry !== undefined, 'htmlPropUses: the stack held a node');
    const { node, ancestry } = entry;
    const tagged = node.kind === 'element' || node.kind === 'component';
    const name = tagged ? (node.name ?? '') : '';
    const fragment = name === 'Fragment';
    const local = setHtmlLocal(node.props?.['set:html']);
    const prop = tagged && local !== undefined ? propOf(local) : undefined;
    if (prop !== undefined && (node.kind === 'element' || fragment)) {
      const hosts = fragment ? ancestry : [name, ...ancestry];
      const list = uses.get(prop) ?? [];
      list.push(hostContentModel(hosts.slice(0, HOST_ANCESTRY_MAX)));
      uses.set(prop, list);
    }
    // A fragment draws no element: what is inside it sits in the element around it.
    const below = tagged && !fragment && name !== '' ? [name, ...ancestry].slice(0, HOST_ANCESTRY_MAX) : ancestry;
    for (const child of node.children ?? []) {
      stack.push({ node: child, ancestry: below });
    }
  }
  assert(visited <= LIMITS.treeNodesMax + 1, 'htmlPropUses: the walk is bounded by the tree limit');
  return uses;
}

// `set:html={title}`: the name the template reads; anything else (a call, a member, a literal) is not one prop's HTML.
function setHtmlLocal(attr: Attr | undefined): string | undefined {
  if (attr?.type !== 'expr') {
    return undefined;
  }
  const name = attr.value.trim();
  return /^[A-Za-z_$][\w$]*$/.test(name) ? name : undefined;
}
