// JavaScript comments around the markup in a condition's branch, `{page ? ( /* the home page */ <Layout /> ) : null}`.
// A branch's parentheses are JavaScript, so a comment there is written bare, not as `{/* */}`. Each one is read as a
// comment node beside the markup (`script` says which spelling it had), so the branch still reads as markup and the
// comment is a Navigator item like any other. Without this the branch did not start with `<` and the whole condition
// became one row of code.

import { assert } from '../../shared/core/assert';
import { VOID_ELEMENTS, RAW_ELEMENTS, makeId } from './astroAttrs';
import { findMatchingParen } from './astroLexical';
import { findMatchingClose, findMatchingFragmentClose } from './astroScan';
import { scanTag } from './astroTag';
import type { ParserNode } from './astroParserTypes';

export interface BranchSource {
  /** Comments before the markup, in source order. */
  readonly lead: readonly ParserNode[];
  /** What is left: the branch without its comments, wrapping parentheses and surrounding whitespace. */
  readonly core: string;
  /** Where `core` starts in the text that was split. */
  readonly coreAt: number;
  /** Comments after the markup, in source order. */
  readonly trail: readonly ParserNode[];
}

interface CommentRun {
  readonly comments: readonly ParserNode[];
  /** Where the first character that is neither whitespace nor comment is. */
  readonly end: number;
}

// The comments and whitespace from `from`, up to `to`. Each pass moves forward, so the text bounds the loop.
function readComments(text: string, from: number, to: number, base: number | undefined): CommentRun {
  const comments: ParserNode[] = [];
  let position = from;
  while (position < to) {
    if (/\s/.test(text.charAt(position))) {
      position++;
      continue;
    }
    const opening = text.slice(position, position + 2);
    let valueEnd: number;
    let end: number;
    if (opening === '/*') {
      valueEnd = text.indexOf('*/', position + 2);
      if (valueEnd === -1 || valueEnd + 2 > to) {
        break;
      }
      end = valueEnd + 2;
    } else if (opening === '//') {
      const newline = text.slice(0, to).indexOf('\n', position + 2);
      end = newline === -1 ? to : newline;
      valueEnd = text.charAt(end - 1) === '\r' ? end - 1 : end;
      end = valueEnd;
    } else {
      break;
    }
    const node: ParserNode = { id: makeId(), kind: 'comment', value: text.slice(position + 2, valueEnd), script: opening === '/*' ? 'block' : 'line' };
    comments.push(base === undefined ? node : { ...node, start: base + position, end: base + end });
    assert(end > position, 'A comment moves the read forward');
    position = end;
  }
  return { comments, end: position };
}

// Where one element, fragment or HTML comment starting at `position` ends, or undefined when it never does.
function markupItemEnd(text: string, position: number): number | undefined {
  if (text.startsWith('<!--', position)) {
    const close = text.indexOf('-->', position + 4);
    return close === -1 ? undefined : close + 3;
  }
  if (text.startsWith('<>', position)) {
    const close = findMatchingFragmentClose(text, position + 2);
    return close === -1 ? undefined : close + 3;
  }
  const tag = scanTag(text, position);
  if (!tag) {
    return undefined;
  }
  if (tag.selfClose === '/' || VOID_ELEMENTS.has(tag.name)) {
    return tag.end;
  }
  const close = RAW_ELEMENTS.has(tag.name) ? text.indexOf(`</${tag.name}`, tag.end) : findMatchingClose(text, tag.end, tag.name);
  if (close === -1) {
    return undefined;
  }
  const end = text.indexOf('>', close);
  return end === -1 ? undefined : end + 1;
}

// Where the run of sibling markup starting `text` ends. A comment between two siblings is not skipped: that is page
// text, not JavaScript.
function markupRunEnd(text: string): number | undefined {
  let end: number | undefined;
  let position = 0;
  while (text.charAt(position) === '<') {
    const next = markupItemEnd(text, position);
    if (next === undefined) {
      return undefined;
    }
    assert(next > position, 'Markup moves the read forward');
    end = next;
    position = next;
    while (/\s/.test(text.charAt(position))) {
      position++;
    }
  }
  return end;
}

/** `raw`, one side of a condition, with the comments around its markup taken out. `base` is where `raw` starts in the file. */
export function splitBranchComments(raw: string, base: number | undefined): BranchSource {
  const lead: ParserNode[] = [];
  let trail: readonly ParserNode[] = [];
  let from = 0;
  let to = raw.length;
  // Each pass that goes on removes a pair of parentheses, so the text bounds the passes.
  for (let pass = 0; pass <= raw.length; pass++) {
    const before = readComments(raw, from, to, base);
    lead.push(...before.comments);
    from = before.end;
    to = from + raw.slice(from, to).trimEnd().length;
    if (raw.charAt(from) === '(') {
      const close = findMatchingParen(raw.slice(0, to), from);
      const after = close === -1 ? undefined : readComments(raw, close + 1, to, base);
      if (after !== undefined && after.end === to) {
        trail = [...after.comments, ...trail];
        from += 1;
        to = close;
        continue;
      }
    } else if (raw.charAt(from) === '<') {
      const end = markupRunEnd(raw.slice(from, to));
      if (end !== undefined) {
        const after = readComments(raw, from + end, to, base);
        if (after.end === to) {
          trail = [...after.comments, ...trail];
          to = from + end;
        }
      }
    }
    break;
  }
  return { lead, core: raw.slice(from, to).trimEnd(), coreAt: from, trail };
}

/** Whether markup in a loop body has a JavaScript comment after it, which read as markup would be text on the page. */
export function hasTrailingComment(markup: string): boolean {
  return splitBranchComments(markup, undefined).trail.length > 0;
}
