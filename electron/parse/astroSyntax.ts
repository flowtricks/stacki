// The TypeScript syntax helpers every reader of a component's frontmatter
// shares: a bounded walk over a syntax tree, and the test for `Astro.props`
// (through the `as` and parentheses a component may wrap it in). The prop
// model (propModel/) and the Properties panel's editor
// (electron/properties/propertySyntax.ts, which re-exports these) read the
// same nodes the same way.
import ts from 'typescript';
import { assert } from '../../shared/core/assert';

/**
 * Every node beneath and including `root`, breadth first. The walk is bounded
 * by the nodes it was given, never by a fixed count: a component's frontmatter
 * is user content and may be any size (AGENTS.md rule 11). The parser builds a
 * tree in which each child's span lies inside its parent's, so every node is
 * queued once, by its one parent, and the walk ends after the tree's own node
 * count; the span assertions check that shape as the walk goes.
 */
export function syntaxNodes(root: ts.Node): readonly ts.Node[] {
  const nodes: ts.Node[] = [root];
  for (let index = 0; index < nodes.length; index += 1) {
    const node = nodes[index];
    assert(node !== undefined, 'syntaxNodes: a queued node exists');
    node.forEachChild((child) => {
      assert(child.pos >= node.pos, 'syntaxNodes: a child starts inside its parent');
      assert(child.end <= node.end, 'syntaxNodes: a child ends inside its parent');
      nodes.push(child);
    });
  }
  assert(nodes[0] === root, 'syntaxNodes: the walk starts at the root');
  return nodes;
}

export function isAstroProps(node: ts.Node | undefined): boolean {
  if (!node) {
    return false;
  }
  if (ts.isAsExpression(node) || ts.isParenthesizedExpression(node)) {
    return isAstroPropsUnwrap(node);
  }
  return ts.isPropertyAccessExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 'Astro' && node.name.text === 'props';
}
// `(Astro.props as Props)` nests a wrapper or two, a generated file any number. Each step moves to the wrapped
// expression, a child inside the wrapper's span, so the walk ends within the wrappers the source wrote.
function isAstroPropsUnwrap(node: ts.AsExpression | ts.ParenthesizedExpression): boolean {
  let current: ts.Expression = node;
  for (let wrapper = wrapperOf(current); wrapper !== undefined; wrapper = wrapperOf(current)) {
    assert(wrapper.expression.end <= wrapper.end, 'isAstroPropsUnwrap: the wrapped expression is inside its wrapper');
    current = wrapper.expression;
  }
  return isAstroProps(current);
}

function wrapperOf(node: ts.Expression): ts.AsExpression | ts.ParenthesizedExpression | undefined {
  if (ts.isAsExpression(node)) {
    return node;
  }
  return ts.isParenthesizedExpression(node) ? node : undefined;
}
