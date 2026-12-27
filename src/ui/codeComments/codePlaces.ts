// What stands at each place of an Astro or JSX file, so a comment is written in the form that place takes
// (commentSyntax.ts). The editor's own grammar for `.astro` is the HTML one, which reads the frontmatter and every
// `{expression}` as text, and would put `<!-- -->` around JavaScript.
//
// Method: one pass over the text with a stack of what is open: markup, a tag, an expression, a template string. It is a
// lexer, not a parser: it only has to know where one language stops and the next starts. Code is whatever the person has
// typed so far, so nothing throws and an unclosed piece runs to the end. A regular expression is told from a division,
// and an element from "less than", by what stands before it.
import { HTML_VOID_TAGS } from '../../../shared/page/htmlTags';
import { assert } from '../../../shared/core/assert';

/**
 * `element` is an element that starts inside an expression, up to its attributes; `tag` is between a tag's name and its
 * `>`; `none` is a place no comment can stand (a frontmatter fence, JSON in a script tag).
 */
export type CodePlace = 'markup' | 'element' | 'tag' | 'script' | 'style' | 'none';

export interface CodePlaceSpan {
  readonly from: number;
  readonly place: CodePlace;
}

type Frame =
  | { readonly kind: 'markup'; readonly root: boolean; readonly depth: number }
  | { readonly kind: 'tag'; readonly from: number; readonly name: string }
  | { readonly kind: 'script'; readonly root: boolean; readonly depth: number }
  | { readonly kind: 'template' };

// The characters, and the words, after which a value starts: a `/` there opens a regular expression and a `<` an element.
const VALUE_STARTS_AFTER: ReadonlySet<string> = new Set(['', ...'(,=:[!&|?{};<>+-*%~^']);
const VALUE_STARTS_AFTER_WORD: ReadonlySet<string> = new Set(['return', 'case', 'default', 'typeof', 'yield', 'await', 'else', 'do', 'in', 'of', 'void']);
// `<T,>(…) =>` and `<T extends U>(…) =>` are type parameters, not elements.
const ELEMENT_START = /<(?:>|[A-Za-z_$][\w$.:-]*(?!\s*,|\s+extends\b|[\w$.:-]))/y;
const TAG_NAME = /[\w$.:-]*/y;
const WORD = /[\w$]+/y;
const REGULAR_EXPRESSION = /\/(?:\\.|\[(?:\\.|[^\]\\\n])*\]|[^/\\\n[])+\/\w*/y;

/** The frontmatter between its two `---` fences, or undefined for a file without one. An unclosed one runs to the end. */
export function frontmatterSpan(text: string): { readonly from: number; readonly to: number; readonly end: number } | undefined {
  const open = /^\s*---/.exec(text);
  if (open === null) {
    return undefined;
  }
  const from = open[0].length;
  const close = /\n[ \t]*---/.exec(text.slice(from));
  if (close === null) {
    return { from, to: text.length, end: text.length };
  }
  const end = from + close.index + close[0].length;
  return { from, to: end - 3, end };
}

export function astroPlaces(text: string): readonly CodePlaceSpan[] {
  const frontmatter = frontmatterSpan(text);
  if (frontmatter === undefined) {
    return placesFrom(text, 0, 'markup');
  }
  const { from, to, end } = frontmatter;
  const head: readonly CodePlaceSpan[] = [
    { from: 0, place: 'none' },
    { from, place: 'script' },
  ];
  return end === text.length && to === end ? head : [...head, { from: to, place: 'none' }, ...placesFrom(text, end, 'markup')];
}

export function jsxPlaces(text: string): readonly CodePlaceSpan[] {
  return placesFrom(text, 0, 'script');
}

/** The place that holds `position`. */
export function placeAt(spans: readonly CodePlaceSpan[], position: number): CodePlace {
  let low = 0;
  let high = spans.length - 1;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if ((spans[middle]?.from ?? 0) <= position) {
      low = middle;
    } else {
      high = middle - 1;
    }
  }
  const span = spans[low];
  assert(span !== undefined, 'placeAt: every text has at least one span');
  return span.place;
}

function placesFrom(text: string, start: number, root: 'markup' | 'script'): readonly CodePlaceSpan[] {
  const spans: CodePlaceSpan[] = [{ from: start, place: root }];
  const frames: Frame[] = [{ kind: root, root: true, depth: 0 }];
  // What came before in the script being read: a character, or 'a' for any word, string or element that is a value.
  let previous = '';
  const mark = (from: number, place: CodePlace): void => {
    if (spans.at(-1)?.place !== place) {
      spans.push({ from, place });
    }
  };
  const top = (): Frame => {
    const frame = frames.at(-1);
    assert(frame !== undefined, 'placesFrom: the root frame is never closed');
    return frame;
  };
  const openScript = (at: number): number => {
    frames.push({ kind: 'script', root: false, depth: 0 });
    previous = '';
    mark(at + 1, 'script');
    return at + 1;
  };
  // An element opened (+1), closed (-1), or complete in one tag (0). One that began in an expression ends there.
  const countElement = (at: number, step: -1 | 0 | 1): void => {
    const frame = frames.pop();
    assert(frame?.kind === 'markup', 'placesFrom: elements are counted in markup');
    const depth = Math.max(0, frame.depth + step);
    if (depth === 0 && !frame.root) {
      previous = 'a';
      mark(at, 'script');
      return;
    }
    frames.push({ ...frame, depth });
    mark(at, 'markup');
  };
  const readMarkup = (at: number): number => {
    const next = indexOfEither(text, at, '<', '{');
    if (text.charAt(next) === '{') {
      return openScript(next);
    }
    if (text.startsWith('<!--', next)) {
      return endAfter(text, '-->', next + 4);
    }
    if (text.startsWith('<!', next)) {
      return endAfter(text, '>', next);
    }
    if (text.startsWith('</', next)) {
      const end = endAfter(text, '>', next);
      countElement(end, -1);
      return end;
    }
    return openTag(next) ?? next + 1;
  };
  const openTag = (at: number): number | undefined => {
    if (matchAt(ELEMENT_START, text, at) === undefined) {
      return undefined;
    }
    const name = matchAt(TAG_NAME, text, at + 1) ?? '';
    frames.push({ kind: 'tag', from: at, name });
    const end = at + 1 + name.length;
    mark(end, 'tag');
    return end;
  };
  const readTag = (at: number, frame: Frame & { readonly kind: 'tag' }): number => {
    const character = text.charAt(at);
    if (character === '"' || character === "'" || character === '`') {
      return endAfter(text, character, at + 1);
    }
    if (character === '{') {
      return openScript(at);
    }
    if (text.startsWith('/*', at)) {
      return endAfter(text, '*/', at + 2);
    }
    if (character !== '>') {
      return at + 1;
    }
    frames.pop();
    const end = at + 1;
    if (text.charAt(at - 1) === '/' || HTML_VOID_TAGS.has(frame.name)) {
      countElement(end, 0);
      return end;
    }
    countElement(end, 1);
    return root === 'markup' ? readRaw(end, frame) : end;
  };
  // The inside of <style> and <script> is another language, up to its closing tag, whatever it holds.
  const readRaw = (at: number, frame: Frame & { readonly kind: 'tag' }): number => {
    const name = frame.name.toLowerCase();
    if (name !== 'style' && name !== 'script') {
      return at;
    }
    const json = /\btype\s*=\s*["']?[^"'>\s]*json/i.test(text.slice(frame.from, at));
    mark(at, name === 'style' ? 'style' : json ? 'none' : 'script');
    const close = text.slice(at).search(name === 'style' ? /<\/style/i : /<\/script/i);
    const end = close < 0 ? text.length : at + close;
    mark(end, 'markup');
    return end;
  };
  const readScript = (at: number, frame: Frame & { readonly kind: 'script' }): number => {
    const character = text.charAt(at);
    if (/\s/.test(character)) {
      return at + 1;
    }
    if (text.startsWith('//', at)) {
      return endBefore(text, '\n', at);
    }
    if (text.startsWith('/*', at)) {
      return endAfter(text, '*/', at + 2);
    }
    const word = matchAt(WORD, text, at);
    if (word !== undefined) {
      previous = VALUE_STARTS_AFTER_WORD.has(word) ? '' : 'a';
      return at + word.length;
    }
    if (character === '"' || character === "'") {
      previous = 'a';
      return quotedEnd(text, at);
    }
    if (character === '`') {
      frames.push({ kind: 'template' });
      return at + 1;
    }
    if (character === '{' || character === '}') {
      return readBrace(at, frame);
    }
    if (VALUE_STARTS_AFTER.has(previous)) {
      const literal = character === '/' ? matchAt(REGULAR_EXPRESSION, text, at) : undefined;
      if (literal !== undefined) {
        previous = 'a';
        return at + literal.length;
      }
      if (character === '<' && matchAt(ELEMENT_START, text, at) !== undefined) {
        frames.push({ kind: 'markup', root: false, depth: 0 });
        mark(at, 'element');
        return openTag(at) ?? at + 1;
      }
    }
    previous = character;
    return at + 1;
  };
  const readBrace = (at: number, frame: Frame & { readonly kind: 'script' }): number => {
    const opens = text.charAt(at) === '{';
    previous = opens ? '{' : '}';
    if (!opens && frame.depth === 0 && !frame.root) {
      frames.pop();
      const outer = top().kind;
      mark(at + 1, outer === 'template' ? 'script' : outer);
      return at + 1;
    }
    frames[frames.length - 1] = { ...frame, depth: Math.max(0, frame.depth + (opens ? 1 : -1)) };
    return at + 1;
  };
  const readTemplate = (at: number): number => {
    if (text.charAt(at) === '\\') {
      return at + 2;
    }
    if (text.startsWith('${', at)) {
      return openScript(at + 1);
    }
    if (text.charAt(at) === '`') {
      frames.pop();
      previous = 'a';
    }
    return at + 1;
  };
  const read = (at: number): number => {
    const frame = top();
    switch (frame.kind) {
      case 'markup':
        return readMarkup(at);
      case 'tag':
        return readTag(at, frame);
      case 'script':
        return readScript(at, frame);
      case 'template':
        return readTemplate(at);
      default: {
        const exhaustive: never = frame;
        return exhaustive;
      }
    }
  };
  let index = start;
  while (index < text.length) {
    const next = read(index);
    // `readRaw` may end a tag where its content is empty, but a tag's own `>` was read by then.
    assert(next > index, 'placesFrom: every step moves forward');
    index = next;
  }
  return spans;
}

function matchAt(pattern: RegExp, text: string, at: number): string | undefined {
  const sticky = pattern;
  sticky.lastIndex = at;
  return sticky.exec(text)?.[0];
}

function indexOfEither(text: string, from: number, first: string, second: string): number {
  for (let index = from; index < text.length; index += 1) {
    const character = text.charAt(index);
    if (character === first || character === second) {
      return index;
    }
  }
  return text.length;
}

function endAfter(text: string, token: string, from: number): number {
  const at = text.indexOf(token, from);
  return at < 0 ? text.length : at + token.length;
}

function endBefore(text: string, token: string, from: number): number {
  const at = text.indexOf(token, from);
  return at < 0 ? text.length : at;
}

// A string ends at its quote, or at the line's end when the person has not closed it yet.
function quotedEnd(text: string, from: number): number {
  const quote = text.charAt(from);
  for (let index = from + 1; index < text.length; index += 1) {
    const character = text.charAt(index);
    if (character === '\\') {
      index += 1;
    } else if (character === quote) {
      return index + 1;
    } else if (character === '\n') {
      return index;
    }
  }
  return text.length;
}
