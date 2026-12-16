// YAML color for the code editor and for code that is only shown: a `.yml` or `.yaml` file opened from the Files panel
// (files/fileLanguage.ts), a YAML fence or file in a CodeBlock (codeHighlight.ts), and a CMS entry's list or group
// field opened as code (cms/structuredCode.ts). No CodeMirror YAML package is installed and adding one for color alone
// is not worth a dependency (AGENTS.md §17), so this is a small stream lexer, as tomlSyntax.ts is: comments, keys, list
// dashes, quoted strings, numbers, booleans, null and block scalars (`run: |`), in the tags the app's highlight style
// already colors. The job is color, not a parse (the `yaml` package parses): text it cannot read stays plain rather
// than going red.
import { StreamLanguage, type Language, type StringStream } from '@codemirror/language';
import { tags as t } from '@lezer/highlight';
import { assert } from '../../shared/core/assert';

const TOKEN_TAGS = {
  comment: t.comment,
  meta: t.processingInstruction,
  property: t.propertyName,
  string: t.string,
  number: t.number,
  bool: t.bool,
  null: t.null,
  punctuation: t.punctuation,
} as const;

type TokenName = keyof typeof TOKEN_TAGS;

// What is carried between tokens: inside a block scalar (`run: |`), the indentation of the line that opened it. Every
// following line indented deeper is the scalar's text, however much it looks like a key or a comment. Its indentation
// is one plain token and the rest of the line another (`blockTextNext`), so the text's color starts where the text does.
interface YamlState {
  readonly blockParentIndentation: number | undefined;
  readonly blockTextNext: boolean;
}

// A token's style and the state after it: the lexer is pure, and only `token` stores the state (as tomlSyntax.ts does).
interface YamlStep {
  readonly style: TokenName | undefined;
  readonly state: YamlState;
}

const OUTSIDE_BLOCK: YamlState = { blockParentIndentation: undefined, blockTextNext: false };

const NUMBER = /^[-+]?(?:\d[\d_]*(?:\.\d+)?(?:e[-+]?\d+)?|\.inf|\.nan)(?=\s*(?:#|$|,|\]|\}))/i;
const KEY = /^(?:"(?:[^"\\]|\\.)*"|'[^']*'|[^\s#:[\]{},][^#:]*?)(?=\s*:(?:\s|$))/;

const BLOCK_SCALAR = /^[|>][-+1-9]{0,2}(?=\s*(?:#|$))/;

function step(stream: StringStream, state: YamlState): YamlStep {
  if (state.blockTextNext) {
    stream.skipToEnd();
    return { style: 'string', state: { ...state, blockTextNext: false } };
  }
  // Mid-line, the state stands (after a `|`, the rest of its own line keeps the block open). A line that is not an
  // open block scalar's text is outside any block.
  let inside = state;
  if (stream.sol()) {
    const blockLine = blockScalarLine(stream, state);
    if (blockLine !== 'outside') {
      return blockLine;
    }
    inside = OUTSIDE_BLOCK;
  }
  if (stream.eatSpace()) {
    return { style: undefined, state: inside };
  }
  if (stream.match(BLOCK_SCALAR)) {
    return { style: 'punctuation', state: { blockParentIndentation: stream.indentation(), blockTextNext: false } };
  }
  return { style: plainStep(stream), state: inside };
}

// One token outside a block scalar, which carries nothing to the next.
function plainStep(stream: StringStream): TokenName {
  if (stream.sol() && stream.match(/^(?:---|\.\.\.)(?=\s|$)/)) {
    return 'meta';
  }
  if (stream.match('#')) {
    stream.skipToEnd();
    return 'comment';
  }
  if (stream.match(/^-(?=\s|$)/) || stream.match(/^[:[\]{},]/)) {
    return 'punctuation';
  }
  if (stream.match(KEY)) {
    return 'property';
  }
  if (stream.match(/^"(?:[^"\\]|\\.)*"?/) || stream.match(/^'[^']*'?/)) {
    return 'string';
  }
  if (stream.match(/^(?:true|false)(?=\s*(?:#|$|,|\]|\}))/i)) {
    return 'bool';
  }
  if (stream.match(/^(?:null|~)(?=\s*(?:#|$|,|\]|\}))/i)) {
    return 'null';
  }
  if (stream.match(NUMBER)) {
    return 'number';
  }
  // A plain scalar runs to the end of the line, or to a comment.
  stream.match(/^[^#]+/);
  if (stream.current() === '') {
    stream.next();
  }
  return 'string';
}

// A line's first token while a block scalar is open: the whole line as its text, or 'outside' once a line is indented
// no deeper than the line that opened it (that line is YAML again, read by `step`). A line of only spaces stays inside.
function blockScalarLine(stream: StringStream, state: YamlState): YamlStep | 'outside' {
  const parentIndentation = state.blockParentIndentation;
  if (parentIndentation === undefined) {
    return 'outside';
  }
  if (stream.match(/^\s*$/)) {
    return { style: undefined, state };
  }
  if (stream.indentation() > parentIndentation) {
    // The line is deeper, so it opens with at least one space: that run is its own token.
    const indented = stream.eatSpace();
    assert(indented, 'yaml: a line inside a block scalar is indented');
    return { style: undefined, state: { blockParentIndentation: parentIndentation, blockTextNext: true } };
  }
  return 'outside';
}

/** YAML for CodeMirror: color only. */
export const yamlLanguage: Language = StreamLanguage.define<{ lexerState: YamlState }>({
  name: 'yaml',
  startState: () => ({ lexerState: OUTSIDE_BLOCK }),
  copyState: (state) => ({ lexerState: state.lexerState }),
  // CodeMirror's stream parser advances the state object it hands in, and reads "no style" as null.
  token(stream, state) {
    const before = stream.pos;
    const next = step(stream, state.lexerState);
    assert(stream.pos > before, 'yaml: every token moves forward');
    // eslint-disable-next-line no-param-reassign -- StreamParser advances its state in place.
    state.lexerState = next.state;
    // eslint-disable-next-line stacki/no-null -- StreamParser spells "no style" as null.
    return next.style ?? null;
  },
  tokenTable: TOKEN_TAGS,
});
