// A JavaScript comment beside a branch's markup (astroBranchComments.ts) is written bare there. Anywhere markup is
// read, the same characters would be text on the page, so a comment moved out of its branch is written `{/* */}`.

import type { ParserNode } from './astroParserTypes';

type ScriptComment = Extract<ParserNode, { kind: 'comment' }> & { script: 'block' | 'line' };

export function isScriptComment(node: ParserNode): node is ScriptComment {
  return node.kind === 'comment' && node.script !== undefined;
}

/** The comment as JavaScript. A line comment edited to hold a line break can only be written as a block one. */
export function scriptCommentText(node: Extract<ParserNode, { kind: 'comment' }>): string {
  return node.script === 'line' && !node.value.includes('\n') ? `//${node.value}` : `/*${node.value}*/`;
}

/** `node` as it is written among markup. */
export function asMarkupComment(node: ParserNode): ParserNode {
  if (!isScriptComment(node)) {
    return node;
  }
  const written: ParserNode = { ...node, jsx: true };
  delete written.script;
  return written;
}

export interface BranchParts {
  readonly lead: readonly ParserNode[];
  readonly body: readonly ParserNode[];
  readonly trail: readonly ParserNode[];
}

/** A branch's children: the JavaScript comments at either end, and what stands between them. */
export function branchParts(kids: readonly ParserNode[]): BranchParts {
  const first = kids.findIndex((kid) => !isScriptComment(kid));
  if (first === -1) {
    return { lead: kids, body: [], trail: [] };
  }
  let end = kids.length;
  while (end > first && kids.slice(end - 1, end).every(isScriptComment)) {
    end--;
  }
  return { lead: kids.slice(0, first), body: kids.slice(first, end), trail: kids.slice(end) };
}
