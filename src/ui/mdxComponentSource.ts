// An MDX component block's source read as props and written back one prop at a time (MdxComponentCard.tsx edits it).
//
// The block is kept as its own text (markdownRead.ts `MDX_COMPONENT_CLASS`), so the only edits are the ones a prop
// makes: setting a prop rewrites that attribute's bytes and nothing else, a new prop goes after the last one, and a
// reset removes the attribute with the space before it. Everything else, the children, the spreads, the spacing and
// the quotes of every other prop, stays exactly as written.
import { assert } from '../../shared/core/assert';
import { expressionEnd } from '../../shared/page/markdownRead';

export const MDX_COMPONENT_LIMITS = {
  /** The most attributes one opening tag is read with; past it, the tag is read as having none it can edit. */
  attributesMax: 200,
} as const;

/** One attribute of the opening tag, with where its bytes are. */
export type MdxAttribute =
  | { readonly kind: 'string'; readonly name: string; readonly value: string; readonly start: number; readonly end: number }
  | { readonly kind: 'expression'; readonly name: string; readonly code: string; readonly start: number; readonly end: number }
  | { readonly kind: 'flag'; readonly name: string; readonly start: number; readonly end: number }
  | { readonly kind: 'spread'; readonly code: string; readonly start: number; readonly end: number };

export interface MdxTag {
  readonly name: string;
  readonly attributes: readonly MdxAttribute[];
  /** Where a new attribute goes: just before the tag's `/>` or `>`, after any space before it. */
  readonly insertAt: number;
}

/** A prop's new value, as a prop's editor gives it. */
export type MdxPropWrite =
  { readonly kind: 'string'; readonly value: string } | { readonly kind: 'expression'; readonly code: string } | { readonly kind: 'remove' };

const NAME = /[A-Za-z_$][\w$.:-]*/y;

/** The component's opening tag; undefined when the source is not one component's tag the editor can read. */
export function readMdxTag(source: string): MdxTag | undefined {
  const open = /^ {0,3}<([A-Z][\w.]*)/.exec(source);
  const name = open?.[1];
  if (open === null || name === undefined) {
    return undefined;
  }
  const attributes: MdxAttribute[] = [];
  let at = open[0].length;
  for (let count = 0; count <= MDX_COMPONENT_LIMITS.attributesMax; count++) {
    at = skipSpace(source, at);
    const character = source[at];
    if (character === undefined) {
      return undefined;
    }
    if (character === '>' || source.startsWith('/>', at)) {
      // The space before the close is where a new prop goes after: `<Card a="1" />` gains ` b="2"` before ` />`.
      const insertAt = source.slice(0, at).trimEnd().length;
      return { name, attributes, insertAt };
    }
    const attribute = readAttribute(source, at);
    if (attribute === undefined) {
      return undefined;
    }
    attributes.push(attribute);
    at = attribute.end;
  }
  return undefined;
}

function skipSpace(source: string, from: number): number {
  let at = from;
  while (at < source.length && /\s/.test(source[at] ?? '')) {
    at += 1;
  }
  return at;
}

function readAttribute(source: string, start: number): MdxAttribute | undefined {
  if (source[start] === '{') {
    const end = expressionEnd(source, start);
    return end === undefined ? undefined : { kind: 'spread', code: source.slice(start, end), start, end };
  }
  NAME.lastIndex = start;
  const name = NAME.exec(source)?.[0];
  if (name === undefined) {
    return undefined;
  }
  const afterName = start + name.length;
  const equals = skipSpace(source, afterName);
  if (source[equals] !== '=') {
    return { kind: 'flag', name, start, end: afterName };
  }
  const valueAt = skipSpace(source, equals + 1);
  const quote = source[valueAt];
  if (quote === '"' || quote === "'") {
    const close = source.indexOf(quote, valueAt + 1);
    return close < 0 ? undefined : { kind: 'string', name, value: source.slice(valueAt + 1, close), start, end: close + 1 };
  }
  if (quote === '{') {
    const end = expressionEnd(source, valueAt);
    return end === undefined ? undefined : { kind: 'expression', name, code: source.slice(valueAt + 1, end - 1), start, end };
  }
  return undefined;
}

/** The attribute a prop is written as; a string that holds its own quote goes in an expression, which can say it. */
export function attributeText(name: string, write: Exclude<MdxPropWrite, { readonly kind: 'remove' }>): string {
  assert(/^[A-Za-z_$][\w$.:-]*$/.test(name), 'A prop name is an attribute name');
  switch (write.kind) {
    case 'string':
      return write.value.includes('"') ? `${name}={${JSON.stringify(write.value)}}` : `${name}="${write.value}"`;
    case 'expression':
      return `${name}={${write.code}}`;
    default: {
      const exhaustive: never = write;
      return exhaustive;
    }
  }
}

/** The source with one prop set, added or removed, every other byte as it was. */
export function writeMdxProp(source: string, name: string, write: MdxPropWrite): string {
  const tag = readMdxTag(source);
  assert(tag !== undefined, 'A prop is written into a component tag the editor read');
  const existing = tag.attributes.find((attribute) => attribute.kind !== 'spread' && attribute.name === name);
  let next: string;
  if (existing === undefined) {
    if (write.kind === 'remove') {
      return source;
    }
    next = `${source.slice(0, tag.insertAt)} ${attributeText(name, write)}${source.slice(tag.insertAt)}`;
  } else if (write.kind === 'remove') {
    // The attribute and the space before it go; the space after stays, so `<Card a="1" b="2" />` keeps its shape.
    const from = source.slice(0, existing.start).trimEnd().length;
    next = source.slice(0, from) + source.slice(existing.end);
  } else {
    next = source.slice(0, existing.start) + attributeText(name, write) + source.slice(existing.end);
  }
  assert(readMdxTag(next)?.name === tag.name, 'Writing a prop keeps the component');
  return next;
}

/** A component's import line, its path relative to the entry's folder as Astro resolves it. */
export function importLine(name: string, componentFile: string, entryFolder: string): string {
  assert(/^[A-Z][\w]*$/.test(name), 'A component is imported under a capitalised name');
  const from = entryFolder.split('/').filter((part) => part !== '');
  const to = componentFile.split('/').filter((part) => part !== '');
  let shared = 0;
  while (shared < from.length && shared < to.length - 1 && from[shared] === to[shared]) {
    shared += 1;
  }
  const up = from.slice(shared).map(() => '..');
  const relative = [...up, ...to.slice(shared)].join('/');
  const path = up.length === 0 ? `./${relative}` : relative;
  return `import ${name} from '${path}';`;
}

/** Whether a body's import lines already bring in `name`, so inserting it again adds no second import. */
export function importsName(esm: string, name: string): boolean {
  return new RegExp(`^\\s*import\\s+(?:${name}\\b|[^;]*\\{[^}]*\\b${name}\\b[^}]*\\})`, 'm').test(esm);
}
