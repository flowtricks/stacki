// Whether a value written in the project and a value the page holds say the same.
//
// The browser never gives back the text it was given. It parses a value and spells it its own way:
// `repeat(2, minmax(0, 1fr))` comes back as `repeat(2, minmax(0px, 1fr))`, `#fff` as
// `rgb(255, 255, 255)`, `.2s ease` as `0.2s`. Compared as text, most values with a
// number, a color or a default in them looked like someone else's, and the panel drew their labels
// as overridden with nothing overriding them. So both sides are spelled by one parser, the one of
// the browser the panel runs in, before they are compared. It is the same engine as the canvas, on
// Desktop and in Studio alike, and a value it does not accept is left to the plain text comparison.
//
// Cost: a value is parsed only when its plain text differs, and once per check of an element: a
// hundred parses take under a millisecond. What a check learned is dropped with it, so the memory held
// is that of one element's own values, whatever the size of the project.

import type { BlockDeclaration } from './resolved';

/** Compares what the project writes with what the page holds. */
export type DeclaredValues = {
  /** Whether two declared values of `property` say the same, however each is spelled. */
  readonly same: (property: string, left: string, right: string) => boolean;
  /** Whether `served` is `written` with its relative addresses resolved, as the dev server serves a
   *  stylesheet's `url("./pic.png")` as `url("/src/styles/pic.png")`. */
  readonly sameServed: (property: string, written: string, served: string) => boolean;
  /** What a whole block holds for a property: '' when only a shorthand holding a `var()` sets it, undefined when nothing does. */
  readonly heldBy: (block: readonly BlockDeclaration[], property: string) => string | undefined;
};

/**
 * The comparisons for one check of the panel against the page. Not kept longer: an edit changes a
 * rule's declarations, and a block read before it would answer for the old ones.
 */
export function createDeclaredValues(): DeclaredValues {
  const spell = createSpeller();
  return {
    same: (property, left, right) => sameDeclaredValue(spell, property, left, right),
    sameServed: (property, written, served) => sameServedValue(spell, property, written, served),
    heldBy: createBlockReader(),
  };
}

const ZERO_LENGTH = /^[+-]?0*\.?0+(?:px|rem|em|%|vw|vh|ch|ex|pt)?$/;

function plainText(value: string): string {
  return value
    .replace(/!important/gi, '')
    .replace(/;\s*$/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

// A style that belongs to no element, for the browser to parse into; undefined where there is no browser.
function detachedStyle(): CSSStyleDeclaration | undefined {
  return typeof document === 'undefined' ? undefined : document.createElement('span').style;
}

/** `value` as the browser spells it for `property`; undefined when it refuses the value or there is no browser. */
type Speller = (property: string, value: string) => string | undefined;

function createSpeller(): Speller {
  // By `property NUL value`; '' for a value the browser refuses.
  const spellings = new Map<string, string>();
  const scratch = detachedStyle();
  return (property, value) => {
    // A custom property keeps the text it was written with: there is nothing to respell.
    if (scratch === undefined || property.startsWith('--')) {
      return undefined;
    }
    const text = plainText(value);
    const key = `${property}\u0000${text}`;
    let spelled = spellings.get(key);
    if (spelled === undefined) {
      scratch.cssText = '';
      scratch.setProperty(property, text);
      spelled = plainText(scratch.getPropertyValue(property));
      spellings.set(key, spelled);
    }
    return spelled === '' ? undefined : spelled;
  };
}

function sameDeclaredValue(spell: Speller, property: string, left: string, right: string): boolean {
  if (property.startsWith('--')) {
    return plainText(left) === plainText(right);
  }
  const clean = (value: string) =>
    plainText(value)
      .toLowerCase()
      .replace(/(^|\s)0(?:\.0+)?(?:px|rem|em|%)(?=\s|$)/g, '$10');
  const first = clean(left);
  const second = clean(right);
  if (first === second) {
    return true;
  }
  if (ZERO_LENGTH.test(first) && ZERO_LENGTH.test(second)) {
    return true;
  }
  const spelled = spell(property, left);
  return spelled !== undefined && spelled === spell(property, right);
}

const ADDRESS = /url\("((?:[^"\\]|\\.)*)"\)/g;

// Only a relative address may differ, and what it names must be the end of the served one.
function sameServedValue(spell: Speller, property: string, written: string, served: string): boolean {
  const first = spell(property, written);
  const second = spell(property, served);
  if (first === undefined || second === undefined) {
    return false;
  }
  if (first.replace(ADDRESS, 'url()') !== second.replace(ADDRESS, 'url()')) {
    return false;
  }
  const servedAddresses = [...second.matchAll(ADDRESS)].map((match) => match[1] ?? '');
  return [...first.matchAll(ADDRESS)].every((match, index) => sameServedAddress(match[1] ?? '', servedAddresses[index] ?? ''));
}

function sameServedAddress(written: string, served: string): boolean {
  if (written === served) {
    return true;
  }
  if (/^(?:[a-z][a-z\d+.-]*:|\/|#)/i.test(written)) {
    return false; // An absolute address is served as it is written.
  }
  const named = written.replace(/^(?:\.{1,2}\/)+/, '');
  return named.length > 0 && served.replace(/\?.*$/, '').endsWith(`/${named.replace(/\?.*$/, '')}`);
}

type BlockReader = DeclaredValues['heldBy'];

function createBlockReader(): BlockReader {
  const parsed = new Map<readonly BlockDeclaration[], CSSStyleDeclaration | undefined>();
  return (block, property) => {
    let style = parsed.get(block);
    if (style === undefined) {
      style = detachedStyle();
      if (style === undefined) {
        return undefined;
      }
      for (const declaration of block) {
        // An earlier important declaration stands: `setProperty` alone would let a later plain one replace it.
        const stands = !declaration.important && style.getPropertyPriority(declaration.prop) === 'important';
        if (!stands) {
          style.setProperty(declaration.prop, plainText(declaration.value), declaration.important ? 'important' : '');
        }
      }
      parsed.set(block, style);
    }
    const value = style.getPropertyValue(property);
    if (value !== '') {
      return value;
    }
    // A longhand of a shorthand that holds a `var()` is set, with no text: '' here, as the page reports it.
    return Array.from(style).includes(property) ? '' : undefined;
  };
}
