// The rich text editor's rules that need no live editor: the Markdown a person
// types and what it becomes, the markup a paste may bring in, and the counts
// shown under the text. HtmlField.tsx and richTextCommands.ts act on these.
import { assert } from '../../shared/core/assert';
import { BOUNDARY_LIMITS } from '../../shared/core/boundary';
import { safeHTMLLink } from '../../shared/page/richPaste';

export const RICH_TEXT_LIMITS = {
  /** The longest run of text an inline shortcut (`**bold**`) wraps. */
  inlineCharsMax: 200,
  /** The longest block prefix (`######`, `1.`) a block shortcut reads. */
  prefixCharsMax: 6,
} as const;

/** The block kinds the editor writes, as their tags. */
export const BLOCKS = ['p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'blockquote', 'pre'] as const;
export type Block = (typeof BLOCKS)[number];

/** What a line's typed prefix turns its block into. */
export type BlockShortcut =
  { readonly kind: 'block'; readonly block: Block } | { readonly kind: 'list'; readonly list: 'ul' | 'ol' } | { readonly kind: 'rule' };

/** An inline run typed in Markdown and the tag it becomes. */
export interface InlineShortcut {
  readonly tag: 'strong' | 'em' | 'code' | 's';
  /** The whole typed run, markers included, counted back from the caret. */
  readonly length: number;
  readonly text: string;
}

// A line's prefix, typed before a space, and what it makes.
const BLOCK_PREFIXES: Readonly<Record<string, BlockShortcut>> = {
  '#': { kind: 'block', block: 'h1' },
  '##': { kind: 'block', block: 'h2' },
  '###': { kind: 'block', block: 'h3' },
  '####': { kind: 'block', block: 'h4' },
  '#####': { kind: 'block', block: 'h5' },
  '######': { kind: 'block', block: 'h6' },
  '>': { kind: 'block', block: 'blockquote' },
  '```': { kind: 'block', block: 'pre' },
  '-': { kind: 'list', list: 'ul' },
  '*': { kind: 'list', list: 'ul' },
  '+': { kind: 'list', list: 'ul' },
  '1.': { kind: 'list', list: 'ol' },
  '1)': { kind: 'list', list: 'ol' },
};

/**
 * The block a paragraph becomes when its text so far is a Markdown prefix and
 * a space (`## `, `- `, `> `), or `---` for a rule. Anything else is text.
 */
export function blockShortcut(lineText: string): BlockShortcut | undefined {
  if (lineText === '---') {
    return { kind: 'rule' };
  }
  if (!lineText.endsWith(' ')) {
    return undefined;
  }
  const prefix = lineText.slice(0, -1);
  if (prefix.length > RICH_TEXT_LIMITS.prefixCharsMax) {
    return undefined;
  }
  return Object.hasOwn(BLOCK_PREFIXES, prefix) ? BLOCK_PREFIXES[prefix] : undefined;
}

// Longest markers first, so `**` is read as bold before `*` as italic.
const INLINE_PATTERNS: readonly (readonly [InlineShortcut['tag'], RegExp])[] = [
  ['strong', /\*\*([^*\s](?:[^*]*[^*\s])?)\*\*$/],
  ['s', /~~([^~\s](?:[^~]*[^~\s])?)~~$/],
  ['code', /`([^`]+)`$/],
  ['em', /(?:^|[^*\w])\*([^*\s](?:[^*]*[^*\s])?)\*$/],
  ['em', /(?:^|[^_\w])_([^_\s](?:[^_]*[^_\s])?)_$/],
];

/** The inline run the text before the caret closes (`**bold**`, `` `code` ``), if any. */
export function inlineShortcut(textBeforeCaret: string): InlineShortcut | undefined {
  const tail = textBeforeCaret.slice(-(RICH_TEXT_LIMITS.inlineCharsMax + 4));
  for (const [tag, pattern] of INLINE_PATTERNS) {
    const match = pattern.exec(tail);
    const text = match?.[1];
    if (match !== null && text !== undefined) {
      const marker = (match[0].length - text.length) / 2;
      // A leading character the pattern needed to see (a space) is not part of the run.
      const length = text.length + Math.floor(marker) * 2;
      assert(length <= match[0].length, 'An inline run is no longer than its match');
      return { tag, length, text };
    }
  }
  return undefined;
}

/**
 * Words and characters in the text, as the field's footer shows them. A word holds a letter or a digit: a dash, a
 * bullet or an ellipsis standing between spaces is punctuation, not a word. Characters are those that are not space.
 */
export function textCounts(text: string): TextCounts {
  assert(text.length <= BOUNDARY_LIMITS.textLengthMax, 'Rich text: text limit exceeded');
  const trimmed = text.trim();
  const words = trimmed === '' ? 0 : trimmed.split(/\s+/).filter((token) => /[\p{L}\p{N}]/u.test(token)).length;
  assert(words <= text.length, 'There are never more words than characters');
  return { words, characters: text.replace(/\s/g, '').length };
}

export interface TextCounts {
  readonly words: number;
  readonly characters: number;
}

/** The prose's counts: the whole text's, less what is shown as source (a kept MDX block, an import) and is not prose. */
export function proseCounts(whole: TextCounts, source: readonly TextCounts[]): TextCounts {
  let words = whole.words;
  let characters = whole.characters;
  for (const part of source) {
    words -= part.words;
    characters -= part.characters;
  }
  assert(words >= 0, 'Source is never more words than the text it is in');
  assert(characters >= 0, 'Source is never more characters than the text it is in');
  return { words, characters };
}

/** Escapes text for insertion as HTML. */
export function escapeHTML(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/**
 * The address a typed link stands for: a safe address as it is, an email as a
 * `mailto:` link, and a bare domain (`example.com/about`) as https. Anything
 * else is not a link.
 */
export function linkAddress(typed: string): string | undefined {
  const text = typed.trim();
  if (text === '' || text.length > BOUNDARY_LIMITS.textLengthMax) {
    return undefined;
  }
  if (safeHTMLLink(text)) {
    return text;
  }
  if (/^[^\s@/]+@[^\s@/]+\.[a-z]{2,}$/i.test(text)) {
    return `mailto:${text}`;
  }
  if (/^[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,}(?::\d+)?(?:[/?#]\S*)?$/i.test(text)) {
    return `https://${text}`;
  }
  return undefined;
}
