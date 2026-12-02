// A general callback, and a function the template calls, are code with markup holes. Interleave it without moving
// returns, declarations, comments, or awaits across their original scopes.
import { assert } from '../../shared/core/assert';
import { LIMITS } from '../../shared/core/limits';
import type { MapNode, ParserNode } from './astroParserTypes';
import { normalizeHead } from './astroScan';

export function serializeMapCallback(
  node: MapNode,
  render: (child: ParserNode, index: number) => string,
  code: (part: string) => string = (part) => part,
): string {
  const parts = node.bodyParts;
  assert(parts !== undefined, 'General callbacks carry their JavaScript parts');
  assert(parts.length === node.children.length + 1, 'Every markup root has surrounding code');
  assert(parts.length <= LIMITS.treeNodesMax + 1, 'Callback serialization is bounded');
  assert(node.head.endsWith('('), 'A normalized callback head ends with its body placeholder');
  const head = node.headSource && normalizeHead(node.headSource) === node.head ? node.headSource : node.head;
  // The head is code too: a chain written across lines keeps its own lines.
  return '{' + code(head.slice(0, -1)) + serializeCodeWithMarkup(parts, node.children, render, code);
}

// A function the template calls (FunctionNode): its parts, braces included, around each piece of markup.
export function serializeCodeWithMarkup(
  parts: readonly string[],
  children: readonly ParserNode[],
  render: (child: ParserNode, index: number) => string,
  code: (part: string) => string,
): string {
  assert(parts.length === children.length + 1, 'Every piece of markup has code on both sides');
  assert(parts.length <= LIMITS.treeNodesMax + 1, 'Function serialization is bounded');
  const output: string[] = [];
  for (let index = 0; index < parts.length; index++) {
    const part = parts[index];
    assert(part !== undefined, 'Function part index is in bounds');
    output.push(code(part));
    const child = children[index];
    if (child !== undefined) {
      output.push(render(child, index));
    }
  }
  return output.join('');
}
