// Which of a component's props nothing in the component reads, for the
// Properties panel's warning. A prop is used when the name the frontmatter
// reads it by (its destructure local: `title`, `propClass` for
// `class: propClass`) appears in an expression of the markup (a binding, a
// spread, a `class:list`, a condition, a loop) or in frontmatter code other
// than its own declaration and destructure, such as a value computed from it.
//
// Read from the file text, the way the Properties panel already holds the
// component (ComponentProperties.source), without running anything. Words in
// the markup's text are not expressions, so a heading that says "title" does
// not count; `<style>` and `<script>` blocks cannot see frontmatter values
// unless they declare `define:vars`, so they are left out otherwise.

import { assert } from '../../shared/core/assert';
import { escapeRegExp } from '../../shared/core/regExpText';
import { PROPERTY_LIMITS } from '../../shared/properties/propertyEditing';
import { identifierMentionSource } from '../../shared/page/identifierMention';
import { BLOCK_ATTRIBUTES } from '../../shared/page/blockAttributes';
import { propsPattern, readPropsDestructure, typeDeclarationSpans } from './loopProps';

const SCRIPT_OR_STYLE = new RegExp(`<(style|script)\\b(${BLOCK_ATTRIBUTES})[\\s\\S]*?<\\/\\1>`, 'gi');

/** The declared prop names nothing in the component reads. */
export function unusedProps(source: string, names: readonly string[]): ReadonlySet<string> {
  assert(names.length <= PROPERTY_LIMITS.fieldsMax, 'unusedProps: property count is bounded');
  const { frontmatter, body } = split(source);
  const destructure = readPropsDestructure(frontmatter);
  // Props read through something this scan does not follow (`const props = Astro.props`,
  // a call, a spread of the whole object) are unknown, not unused: no warning.
  if (destructure === undefined && /Astro\.props(?!\s*\.\s*[\w$]|\s*\[)/.test(withoutDeclarations(frontmatter) + markupExpressions(body).join('\n'))) {
    return new Set();
  }
  const locals = new Map((destructure?.entries ?? []).map((entry) => [entry.key, entry.local]));
  const reading = `${withoutDeclarations(frontmatter)}\n${markupExpressions(body).join('\n')}`;
  // A prop the destructure leaves to `...rest` is read wherever the rest is.
  const pattern = propsPattern(frontmatter);
  const restLocal = pattern === undefined ? undefined : /\.\.\.\s*([A-Za-z_$][\w$]*)/.exec(frontmatter.slice(pattern.from, pattern.to))?.[1];
  const restRead = restLocal !== undefined && identifierIn(reading, restLocal);
  const unused = new Set<string>();
  for (const name of names) {
    const local = locals.get(name);
    // A prop the destructure does not read may still be read as `Astro.props.name`.
    const used =
      local === undefined
        ? restRead ||
          !/^[A-Za-z_$][\w$]*$/.test(name) ||
          new RegExp(`Astro\\.props\\s*(\\.\\s*${identifierMentionSource(name)}|\\[\\s*["']${escapeRegExp(name)}["']\\s*\\])`).test(source)
        : identifierIn(reading, local);
    if (!used) {
      unused.add(name);
    }
  }
  assert(unused.size <= names.length, 'unusedProps: only declared props are reported');
  return unused;
}

function split(source: string): { readonly frontmatter: string; readonly body: string } {
  const match = /^\s*---\r?\n([\s\S]*?)\r?\n---[^\n]*\n?/.exec(source) ?? undefined;
  if (match === undefined) {
    return { frontmatter: '', body: source };
  }
  return { frontmatter: match[1] ?? '', body: source.slice(match[0].length) };
}

// The frontmatter without its `type` and `interface` declarations and the
// destructure pattern, which name every prop without reading it; comments go too.
function withoutDeclarations(frontmatter: string): string {
  const spans = [...typeDeclarationSpans(frontmatter), propsPattern(frontmatter)].filter((node) => node !== undefined);
  let out = frontmatter;
  for (const span of [...spans].sort((left, right) => right.from - left.from)) {
    out = `${out.slice(0, span.from)}${' '.repeat(span.to - span.from)}${out.slice(span.to)}`;
  }
  return out.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/\/\/[^\n]*/g, ' ');
}

// Every `{…}` of the markup, outermost, with comments, styles and scripts
// that cannot read frontmatter values taken out first.
function markupExpressions(body: string): readonly string[] {
  const markup = body
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(SCRIPT_OR_STYLE, (block: string, _tag: string, attributes: string) => (/define:vars/.test(attributes) ? block : ' '));
  const out: string[] = [];
  let depth = 0;
  let start = 0;
  // The markup's own length bounds the walk, so a page of any size is read to its end.
  for (let index = 0; index < markup.length; index++) {
    const character = markup.charAt(index);
    if (character === '{') {
      if (depth === 0) {
        start = index;
      }
      depth++;
    } else if (character === '}' && depth > 0) {
      depth--;
      if (depth === 0) {
        out.push(markup.slice(start, index + 1));
      }
    }
  }
  return out;
}

function identifierIn(text: string, name: string): boolean {
  assert(/^[A-Za-z_$][\w$]*$/.test(name), 'identifierIn: a local is an identifier');
  const escaped = escapeRegExp(name);
  // Not a property of something else (`item.title`), nor part of a longer
  // name; a spread (`{...rest}`) reads it.
  return new RegExp(`(^|[^\\w$.]|\\.\\.\\.)${escaped}(?![\\w$])`).test(text);
}
