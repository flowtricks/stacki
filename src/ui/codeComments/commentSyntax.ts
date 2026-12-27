// Which comment a place in a file takes. CodeMirror asks each grammar for its `commentTokens`, and the grammars answer
// for HTML, CSS, JavaScript and Markdown. This adds what they cannot know:
// - An Astro file is several languages: JavaScript in the frontmatter and in `{expressions}`, `{/* */}` between a tag's
//   attributes, `<!-- -->` around markup, and the style and script tags' own.
// - JSON has no comments, and MDX refuses `<!-- -->`.
// - YAML, TOML, robots.txt and files like `.env` take `#`; their small lexers here say nothing about comments.
// - Sass and Less take `//`, which plain CSS does not: a browser would drop the rule after it.
import { syntaxTree } from '@codemirror/language';
import { EditorState, Prec, type Extension, type Text } from '@codemirror/state';
import { astroPlaces, frontmatterSpan, jsxPlaces, placeAt, type CodePlace, type CodePlaceSpan } from './codePlaces';

interface BlockComment {
  readonly open: string;
  readonly close: string;
}

/** CodeMirror's own shape. Neither key: no comment can be written there. */
interface CommentTokens {
  readonly line?: string;
  readonly block?: BlockComment;
}

const NONE: CommentTokens = {};
const HASH: CommentTokens = { line: '#' };
const STYLE: CommentTokens = { block: { open: '/*', close: '*/' } };
const SCRIPT: CommentTokens = { line: '//', block: { open: '/*', close: '*/' } };
const MARKUP: CommentTokens = { block: { open: '<!--', close: '-->' } };
const BRACED: CommentTokens = { block: { open: '{/*', close: '*/}' } };

const ASTRO_TOKENS: Readonly<Record<CodePlace, CommentTokens>> = {
  markup: MARKUP,
  element: MARKUP,
  tag: BRACED,
  script: SCRIPT,
  style: STYLE,
  none: NONE,
};
// In JSX an element inside JavaScript is JavaScript, and so is what stands between its attributes.
const JSX_TOKENS: Readonly<Record<CodePlace, CommentTokens>> = { ...ASTRO_TOKENS, markup: BRACED, element: SCRIPT, tag: SCRIPT };

const HASH_FILE = /^(?:\.env(?:\..*)?|\.\w*ignore|\.npmrc|\.nvmrc|\.editorconfig|\.gitattributes|dockerfile|_headers|_redirects|.*\.(?:sh|conf|properties))$/i;
// TypeScript's own configuration files allow comments; every other `.json` file breaks on one.
const COMMENTED_JSON = /^(?:tsconfig|jsconfig)(?:\..*)?\.json$/i;

// `lazy` reads the whole file, so it is worked out only when a comment is asked for: CodeMirror also asks for a
// language's other facts (its brackets) at every typed character. `direct` may leave the answer to the grammar.
type TokenSource =
  | { readonly kind: 'lazy'; readonly tokensAt: (state: EditorState, position: number) => CommentTokens }
  | { readonly kind: 'direct'; readonly tokensAt: (state: EditorState, position: number) => CommentTokens | undefined };

/** The comments of an editor, from its language and, when it edits a whole file, that file's path. */
export function commentSyntax(language: string | undefined, filePath: string | undefined): Extension {
  const source = tokensFor(language, filePath);
  if (source === undefined) {
    return [];
  }
  return Prec.highest(
    EditorState.languageData.of((state, position) => {
      if (source.kind === 'lazy') {
        return [
          {
            get commentTokens(): CommentTokens {
              return source.tokensAt(state, position);
            },
          },
        ];
      }
      const tokens = source.tokensAt(state, position);
      return tokens === undefined ? [] : [{ commentTokens: tokens }];
    }),
  );
}

/** For one expression in a field: `//` would also comment out the `}` that closes it in the file. */
export function expressionCommentSyntax(): Extension {
  return Prec.highest(EditorState.languageData.of(() => [{ commentTokens: STYLE }]));
}

function tokensFor(language: string | undefined, filePath: string | undefined): TokenSource | undefined {
  const name = (filePath ?? '').split(/[\\/]/).at(-1) ?? '';
  const extension = name.slice(name.lastIndexOf('.') + 1).toLowerCase();
  switch (extension) {
    case 'json':
      return COMMENTED_JSON.test(name) ? undefined : always(NONE);
    case 'less':
    case 'sass':
    case 'scss':
      return always(SCRIPT);
    case 'jsx':
    case 'tsx':
      return { kind: 'lazy', tokensAt: (state, position) => JSX_TOKENS[placeIn(state, position, 'jsx')] };
    default:
      break;
  }
  if (HASH_FILE.test(name)) {
    return always(HASH);
  }
  switch (language) {
    case 'astro':
      return { kind: 'lazy', tokensAt: (state, position) => ASTRO_TOKENS[placeIn(state, position, 'astro')] };
    case 'json':
      return always(NONE);
    case 'markdown':
      return { kind: 'direct', tokensAt: (state, position) => markdownTokens(state, position, extension === 'mdx' ? BRACED : undefined) };
    case 'robots':
    case 'toml':
    case 'yaml':
      return always(HASH);
    case undefined:
    default:
      return undefined;
  }
}

const always = (tokens: CommentTokens): TokenSource => ({ kind: 'direct', tokensAt: () => tokens });

function markdownTokens(state: EditorState, position: number, body: CommentTokens | undefined): CommentTokens | undefined {
  const place = state.doc.line(1).text.startsWith('---') ? placeAt(spansOf(state.doc, 'markdown'), position) : 'markup';
  if (place !== 'markup') {
    return place === 'none' ? NONE : HASH;
  }
  // A code block's language answers for itself.
  let node = body === undefined ? undefined : syntaxTree(state).resolveInner(position, 1);
  while (node !== undefined) {
    if (node.name === 'FencedCode') {
      return undefined;
    }
    node = node.parent ?? undefined;
  }
  return body;
}

// A line's place is where its text starts, not its indent: `  <p>` in an expression is markup.
function placeIn(state: EditorState, position: number, kind: 'astro' | 'jsx'): CodePlace {
  const line = state.doc.lineAt(position);
  const indent = /^\s*/.exec(line.text.slice(position - line.from))?.[0].length ?? 0;
  return placeAt(spansOf(state.doc, kind), position + indent);
}

const READERS = {
  astro: astroPlaces,
  jsx: jsxPlaces,
  // A Markdown file's frontmatter is YAML; the rest is one place.
  markdown: (text: string): readonly CodePlaceSpan[] => {
    const span = frontmatterSpan(text);
    if (span === undefined || span.to === span.end) {
      return [{ from: 0, place: 'markup' }];
    }
    return [
      { from: 0, place: 'none' },
      { from: span.from, place: 'script' },
      { from: span.to, place: 'none' },
      { from: span.end, place: 'markup' },
    ];
  },
} as const;

// What was read of a text, by kind: a selection of several lines asks once per line.
const readTexts = new WeakMap<Text, { [Kind in keyof typeof READERS]?: readonly CodePlaceSpan[] }>();

function spansOf(document: Text, kind: keyof typeof READERS): readonly CodePlaceSpan[] {
  const held = readTexts.get(document);
  const known = held?.[kind];
  if (known !== undefined) {
    return known;
  }
  const spans = READERS[kind](document.toString());
  readTexts.set(document, { ...held, [kind]: spans });
  return spans;
}
