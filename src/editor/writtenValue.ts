// What a value written in code comes to, read without running it: an instance's
// prop (`buttons={[{ label: "Book a visit", href: "/book" }]}`) or a frontmatter
// constant (`const alt = imageAlt ?? "A pet"`). Literals answer for themselves,
// lists and objects item by item, a name the scope knows as its value, an
// imported image as an image, and a few plain operators (`??`, `||`, `&&`, a
// comparison, a ternary) when their sides are known. Anything else is kept as the
// code it is (codeMarker), so the picker says "set in code" rather than guessing:
// a wrong value is worse than none, because it reads as fact.

import { assert } from '../../shared/core/assert';
import { PLATFORM_LIMITS } from '../../shared/core/limits';
import { codeMarker, imageMarker, marker } from './dataSample';
import type { ImportLike } from './dataSource';
import { parseExpression, type Js } from './loopSyntax';

// A preview string as a value: sampled previews are quoted (`"BloomCraft"`).
const unquote = (value: unknown): unknown => (typeof value === 'string' && /^".*"$/.test(value) ? value.slice(1, -1) : value);

export const WRITTEN_VALUE_LIMITS = {
  /** Nesting read into a written-out value: a card's buttons' links, never a whole data file. */
  depthMax: 6,
  /** Items or fields read from one list or object. */
  entriesMax: 200,
  /** Characters of an expression parsed: any length (AGENTS.md rule 11), the string ceiling. */
  sourceCharsMax: PLATFORM_LIMITS.stringUnitsMax,
} as const satisfies Record<string, number>;

// An image file a default import reads: `import heroPet from "../assets/hero-pet.webp"`.
const IMAGE_FILE = /\.(?:png|jpe?g|gif|webp|avif|svg)(?:\?.*)?$/i;

/** The file's default imports of image files, by the name each is read as. */
export function imageImports(imports: readonly ImportLike[]): ReadonlyMap<string, string> {
  const out = new Map<string, string>();
  for (const imp of imports) {
    const name = imp.name ?? '';
    const spec = imp.path ?? '';
    // Only a default import of an image file is the image itself.
    if (imp.named !== true) {
      if (name !== '' && IMAGE_FILE.test(spec)) {
        out.set(name, spec);
      }
    }
  }
  assert(out.size <= imports.length, 'imageImports: one image per import at most');
  return out;
}

export interface WrittenScope {
  readonly known: ReadonlyMap<string, unknown>;
  readonly images: ReadonlyMap<string, string>;
}

/**
 * What an instance's expression comes to, read without running it: literals as
 * themselves, lists and objects item by item, a name the page's data knows as its
 * value, an imported image as an image, and anything else as the code it is.
 */
export function writtenValue(source: string, scope: WrittenScope): unknown {
  if (source.length > WRITTEN_VALUE_LIMITS.sourceCharsMax) {
    return codeMarker(source);
  }
  const parsed = parseExpression(source);
  if (parsed === undefined) {
    return codeMarker(source);
  }
  assert(parsed.source.includes(source), 'writtenValue: the parsed text is the source');
  return valueOfJs(parsed.expression, parsed.source, scope, 0);
}

// One node of the parsed expression as a value. The depth is bounded; past it, the code stands for the value.
function valueOfJs(js: Js, source: string, scope: WrittenScope, depth: number): unknown {
  const text = source.slice(js.from, js.to);
  if (depth >= WRITTEN_VALUE_LIMITS.depthMax) {
    return codeMarker(text);
  }
  switch (js.kind) {
    case 'string':
    case 'number':
    case 'boolean':
      return js.value;
    case 'null':
      // Absent, as the sampler's own nulls read (an empty value).
      return undefined;
    case 'array':
      return js.items.slice(0, WRITTEN_VALUE_LIMITS.entriesMax).map((item) => valueOfJs(item, source, scope, depth + 1));
    case 'object': {
      const out: Record<string, unknown> = {};
      for (const entry of js.entries.slice(0, WRITTEN_VALUE_LIMITS.entriesMax)) {
        // A spread or a computed key has no name to list it under.
        if (entry.key !== undefined) {
          out[entry.key] = valueOfJs(entry.value, source, scope, depth + 1);
        }
      }
      return out;
    }
    case 'name':
    case 'member':
      return valueOfPath(text, scope);
    case 'binary':
      return valueOfBinary(js.operator, valueOfJs(js.left, source, scope, depth + 1), valueOfJs(js.right, source, scope, depth + 1), text);
    case 'conditional': {
      const test = valueOfJs(js.test, source, scope, depth + 1);
      if (isCode(test)) {
        return codeMarker(text);
      }
      return valueOfJs(test ? js.consequent : js.alternate, source, scope, depth + 1);
    }
    case 'function':
    case 'other':
    case 'new':
    case 'index':
    case 'call':
    case 'await':
    case 'unary':
      return codeMarker(text);
    default: {
      const exhaustive: never = js;
      return exhaustive;
    }
  }
}

// Whether a value is code the reader could not work out.
function isCode(value: unknown): boolean {
  return marker(value) === 'code';
}

// `a ?? b`, `a || b`, `a && b` and the comparisons, when the sides they need are known.
function valueOfBinary(operator: string, left: unknown, right: unknown, text: string): unknown {
  if (isCode(left)) {
    return codeMarker(text);
  }
  switch (operator) {
    case '??':
      return left === null || left === undefined ? right : left;
    case '||':
      return left ? left : right;
    case '&&':
      return left ? right : left;
    default:
      break;
  }
  if (isCode(right)) {
    return codeMarker(text);
  }
  switch (operator) {
    case '===':
    case '==':
      return left === right;
    case '!==':
    case '!=':
      return left !== right;
    default:
      return codeMarker(text);
  }
}

// A name or a path: an imported image, a value the page's data holds, or the code itself.
function valueOfPath(text: string, scope: WrittenScope): unknown {
  const path = text.replace(/\?\./g, '.');
  const image = scope.images.get(path);
  if (image !== undefined) {
    return imageMarker(image);
  }
  if (scope.known.has(path)) {
    const value = unquote(scope.known.get(path));
    // A name whose own value is code is code here too, written as this expression says it.
    return isCode(value) ? codeMarker(text) : value;
  }
  const member = memberOf(path, scope.known);
  return member === undefined ? codeMarker(text) : member;
}

// `buttons.0.label`-style steps into a known value: `card.title` when `card` is known.
function memberOf(path: string, known: ReadonlyMap<string, unknown>): unknown {
  const [root, ...steps] = path.split('.');
  if (root === undefined || !known.has(root) || steps.length === 0) {
    return undefined;
  }
  let value: unknown = known.get(root);
  for (const step of steps.slice(0, MEMBER_STEPS_MAX)) {
    if (typeof value !== 'object' || value === null || isCode(value)) {
      return undefined;
    }
    if (!Object.prototype.hasOwnProperty.call(value, step)) {
      return undefined;
    }
    value = Reflect.get(value, step);
  }
  return steps.length <= MEMBER_STEPS_MAX ? value : undefined;
}

// Steps followed into a known value.
const MEMBER_STEPS_MAX = 8;

/**
 * The prop a frontmatter constant is worked out from, when its value is that prop
 * (`const alt = imageAlt`), a field of it, or it with a fallback (`imageAlt ??
 * "A pet"`, `imageAlt || ""`): the prop's own name. Undefined for anything else.
 */
export function derivedProp(declaration: string, props: ReadonlyMap<string, string>): string | undefined {
  if (declaration.length > WRITTEN_VALUE_LIMITS.sourceCharsMax) {
    return undefined;
  }
  const parsed = parseExpression(declaration);
  if (parsed === undefined) {
    return undefined;
  }
  let js: Js = parsed.expression;
  // Down the left of fallbacks and the object of member reads, a bounded number of steps.
  for (let step = 0; step < WRITTEN_VALUE_LIMITS.depthMax; step++) {
    if (js.kind === 'name') {
      return props.get(js.name);
    }
    if (js.kind === 'member') {
      js = js.object;
    } else if (js.kind === 'binary' && FALLBACK_OPERATORS.has(js.operator)) {
      js = js.left;
    } else {
      return undefined;
    }
  }
  return undefined;
}

const FALLBACK_OPERATORS: ReadonlySet<string> = new Set(['??', '||']);
