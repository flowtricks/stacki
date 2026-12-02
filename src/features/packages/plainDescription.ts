// A package's own description as plain words: npm descriptions are written by their authors and often carry
// Markdown (**bold**, [links](…), `code`, badges) or HTML, and some run to a paragraph of marketing. The screen
// shows them as one quiet line, so this strips the markup and caps the length with an ellipsis at a word
// boundary. Pure; the text is never rendered as markup anywhere, so this is about looks, not safety.
import { assert } from '../../../shared/core/assert';

export const DESCRIPTION_LIMITS = {
  /** Read from the start of a description at most: the cap below needs far less. */
  inputCharsMax: 2000,
  /** The longest plain description kept (the tooltip's text); the row itself cuts with CSS. */
  outputCharsMax: 240,
} as const satisfies Record<string, number>;

const RULES: readonly (readonly [RegExp, string])[] = [
  [/<[^>]{0,500}>/g, ' '], // HTML tags.
  [/!\[[^\]]{0,500}\]\([^)]{0,1000}\)/g, ' '], // Images and badges.
  [/\[([^\]]{0,500})\]\([^)]{0,1000}\)/g, '$1'], // Links keep their text.
  [/(\*\*|__)(.{1,500}?)\1/g, '$2'], // Bold.
  [/(^|[^\w*])\*(\S(?:.{0,500}?\S)?)\*(?=[^\w*]|$)/g, '$1$2'], // Emphasis with stars, never inside 2*3*4.
  [/(^|[^\w])_(\S(?:.{0,500}?\S)?)_(?=[^\w]|$)/g, '$1$2'], // Emphasis with underscores, never inside snake_case.
  [/`{1,3}([^`]{0,500})`{1,3}/g, '$1'], // Code.
  [/~~(.{1,500}?)~~/g, '$1'], // Strikethrough.
  [/(^|\s)#{1,6}\s+/g, '$1'], // Headings.
  [/&(nbsp|amp|lt|gt|quot|#39);/g, ' '], // Common entities, as a space rather than a guess.
  [/[\u0000-\u001f\u007f-\u009f]/g, ' '], // Control characters.
];

/** The description as one plain line, at most `charsMax` characters; undefined when nothing is left. */
export function plainDescription(text: string | undefined, charsMax: number = DESCRIPTION_LIMITS.outputCharsMax): string | undefined {
  assert(Number.isSafeInteger(charsMax), 'plainDescription: the cap is a whole number');
  assert(charsMax >= 8, 'plainDescription: the cap leaves room for a word');
  if (text === undefined) {
    return undefined;
  }
  let value = text.slice(0, DESCRIPTION_LIMITS.inputCharsMax);
  for (const [pattern, replacement] of RULES) {
    value = value.replace(pattern, replacement);
  }
  value = value.replace(/\s+/g, ' ').trim();
  if (value.length === 0) {
    return undefined;
  }
  if (value.length <= charsMax) {
    return value;
  }
  const cut = value.slice(0, charsMax - 1);
  const space = cut.lastIndexOf(' ');
  const kept = (space > charsMax / 2 ? cut.slice(0, space) : cut).replace(/[\s.,;:!?-]+$/, '');
  const out = `${kept}…`;
  assert(out.length <= charsMax, 'plainDescription: the result keeps its cap');
  return out;
}
