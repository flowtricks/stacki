// YAML colour for the code editor: a CMS entry's list or group field opened as code (cms/structuredCode.ts) is YAML
// for a Markdown, MDX or YAML entry. No CodeMirror YAML package is installed and adding one for colour alone is not
// worth a dependency (AGENTS.md §17), so this is a small stream lexer, as tomlSyntax.ts is: comments, keys, list
// dashes, quoted strings, numbers, booleans and null, in the tags the app's highlight style already colours. The job
// is colour, not a parse (the `yaml` package parses): text it cannot read stays plain rather than going red.
import { StreamLanguage, type Language, type StringStream } from '@codemirror/language';
import { tags as t } from '@lezer/highlight';
import { assert } from '../../shared/core/assert';

const TOKEN_TAGS = {
  comment: t.comment,
  property: t.propertyName,
  string: t.string,
  number: t.number,
  bool: t.bool,
  null: t.null,
  punctuation: t.punctuation,
} as const;

type TokenName = keyof typeof TOKEN_TAGS;

const NUMBER = /^[-+]?(?:\d[\d_]*(?:\.\d+)?(?:e[-+]?\d+)?|\.inf|\.nan)(?=\s*(?:#|$|,|\]|\}))/i;
const KEY = /^(?:"(?:[^"\\]|\\.)*"|'[^']*'|[^\s#:[\]{},][^#:]*?)(?=\s*:(?:\s|$))/;

function step(stream: StringStream): TokenName | undefined {
  if (stream.eatSpace()) {
    return undefined;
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

/** YAML for CodeMirror: colour only. */
export const yamlLanguage: Language = StreamLanguage.define<Record<string, never>>({
  name: 'yaml',
  startState: () => ({}),
  token(stream) {
    const before = stream.pos;
    const style = step(stream);
    assert(stream.pos > before, 'yaml: every token moves forward');
    // eslint-disable-next-line stacki/no-null -- StreamParser spells "no style" as null.
    return style ?? null;
  },
  tokenTable: TOKEN_TAGS,
});
