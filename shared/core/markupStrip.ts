// Taking comments, scripts and styles out of markup before reading what is left. One pass of a removing pattern can
// join the text on either side of what it removed into a new match: `<!<!-- x -->-- y -->` loses its inner comment and
// leaves `<!-- y -->`. Each removal here repeats until a pass removes nothing, so what is left holds no match at all.
// A pass that changes the text makes it shorter, so the passes are bounded by the text's own length.

import { assert } from './assert';

// A comment ends at `-->` or at `--!>`, which browsers also accept as its end.
const HTML_COMMENT = /<!--[\s\S]*?--!?>/g;

// An element whose content is raw text, from its opening tag to its closing one. A closing tag may carry spaces or
// junk before its `>` (`</script\t\n bar>`) and may be written in any case, as browsers read it.
const RAW_TEXT_ELEMENTS = {
  script: /<script\b[^>]*>[\s\S]*?<\/script\b[^>]*>/gi,
  style: /<style\b[^>]*>[\s\S]*?<\/style\b[^>]*>/gi,
  template: /<template\b[^>]*>[\s\S]*?<\/template\b[^>]*>/gi,
  noscript: /<noscript\b[^>]*>[\s\S]*?<\/noscript\b[^>]*>/gi,
} as const;

export type RawTextElement = keyof typeof RAW_TEXT_ELEMENTS;

/** The text with every match of `pattern` removed, repeated until no match is left. */
export function removeUntilStable(text: string, pattern: RegExp): string {
  assert(pattern.global, 'removeUntilStable: the pattern removes every match in a pass');
  let current = text;
  let previous: string;
  // At most one pass per character, plus the pass that finds nothing: each changing pass shortens the text.
  let passesLeft = text.length + 1;
  do {
    assert(passesLeft > 0, 'removeUntilStable: every changing pass shortens the text');
    passesLeft -= 1;
    previous = current;
    current = current.replace(pattern, '');
  } while (current !== previous);
  assert(current.length <= text.length, 'removeUntilStable: removing never lengthens the text');
  return current;
}

/** The markup without HTML comments. */
export function withoutHtmlComments(markup: string): string {
  return removeUntilStable(markup, HTML_COMMENT);
}

/** The markup without the named raw-text elements, their content included, and without comments when asked. */
export function withoutRawTextElements(markup: string, names: readonly RawTextElement[], options: { readonly comments: 'remove' | 'keep' }): string {
  assert(names.length > 0, 'withoutRawTextElements: at least one element is named');
  let current = markup;
  let previous: string;
  // Removing one kind can join pieces of another (`<scr<style></style>ipt>`), so the kinds repeat together too.
  let passesLeft = markup.length + 1;
  do {
    assert(passesLeft > 0, 'withoutRawTextElements: every changing pass shortens the markup');
    passesLeft -= 1;
    previous = current;
    for (const name of names) {
      current = removeUntilStable(current, RAW_TEXT_ELEMENTS[name]);
    }
    if (options.comments === 'remove') {
      current = removeUntilStable(current, HTML_COMMENT);
    }
  } while (current !== previous);
  return current;
}
