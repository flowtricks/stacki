// What a rich text body can hold, by its format: one model the toolbar, the paste and the block tools all ask, so a
// `.md` entry is never offered a component and a `.mdoc` entry never takes raw HTML its site would refuse to build.
// docs/richtext-astro.md is the table this encodes.
//
// The format is the entry file's extension. The project's config confirms what the extension implies: Astro loads an
// `.mdx` entry only where `@astrojs/mdx` is configured and an `.mdoc` one only with `@astrojs/markdoc`, so the
// extension alone is trusted when the config cannot be read, and the config adds what no extension says (Markdoc's
// `allowHTML`, a heading id plugin).
import { assert } from '../../shared/core/assert';

export type RichBodyFormat = 'md' | 'mdx' | 'mdoc';

/** A content construct a body may or may not hold. */
export type RichFeature =
  /** A fenced code block, with a language. */
  | 'codeBlock'
  /** A raw HTML block, and the inline HTML the toolbar writes (`<u>`, `<sup>`, `<sub>`). */
  | 'html'
  /** An HTML comment, `<!-- … -->`. */
  | 'htmlComment'
  /** An MDX `import` or `export` line. */
  | 'esm'
  /** A JSX component, `<Card …>`. */
  | 'component'
  /** An MDX expression, `{frontmatter.title}`. */
  | 'expression'
  /** A Markdoc tag, `{% aside %}`. */
  | 'markdocTag'
  /** `## Title {#id}`: a custom heading id a plugin reads. */
  | 'customHeadingId';

/** What the project says beyond the extension; every field optional because a host may not be able to read it. */
export interface RichProjectFacts {
  /** Whether the config was read at all; when not, the extension is trusted alone. */
  readonly read: boolean;
  readonly mdx: boolean;
  readonly markdoc: boolean;
  /** Markdoc's `allowHTML` option. */
  readonly markdocHTML: boolean;
  /** A remark or rehype plugin that reads `{#id}` after a heading. */
  readonly headingIdPlugin: boolean;
}

export const NO_PROJECT_FACTS: RichProjectFacts = { read: false, mdx: false, markdoc: false, markdocHTML: false, headingIdPlugin: false };

export interface RichCapabilities {
  readonly format: RichBodyFormat;
  readonly features: ReadonlySet<RichFeature>;
  /** The config was read and lacks the integration the format needs: the site will not build this entry as it is. */
  readonly integrationMissing: boolean;
}

/** Plain Markdown: what a body with no file of its own (the Instructions panel) holds. */
export const MARKDOWN_CAPABILITIES: RichCapabilities = capabilitiesFor('md', NO_PROJECT_FACTS);

const MARKDOWN_EXTENSIONS = new Set(['md', 'markdown', 'mdown', 'mkdn', 'mkd', 'mdwn']);

/** The format of an entry file by its extension; undefined for a file that is no Markdown body. */
export function richFormatOf(file: string): RichBodyFormat | undefined {
  const extension = /\.([A-Za-z]+)$/.exec(file)?.[1]?.toLowerCase();
  if (extension === undefined) {
    return undefined;
  }
  if (extension === 'mdx') {
    return 'mdx';
  }
  if (extension === 'mdoc') {
    return 'mdoc';
  }
  return MARKDOWN_EXTENSIONS.has(extension) ? 'md' : undefined;
}

/** What a body of this format holds in this project. */
export function capabilitiesFor(format: RichBodyFormat, facts: RichProjectFacts): RichCapabilities {
  const features = new Set<RichFeature>(['codeBlock']);
  switch (format) {
    case 'md':
      features.add('html');
      features.add('htmlComment');
      break;
    case 'mdx':
      // MDX writes HTML as JSX: elements yes, comments never (`{/* … */}` instead).
      features.add('html');
      features.add('esm');
      features.add('component');
      features.add('expression');
      break;
    case 'mdoc':
      features.add('markdocTag');
      if (facts.markdocHTML) {
        features.add('html');
      }
      break;
    default: {
      const exhaustive: never = format;
      return exhaustive;
    }
  }
  if (facts.headingIdPlugin && format !== 'mdoc') {
    features.add('customHeadingId');
  }
  assert(features.has('codeBlock'), 'Every format holds code blocks');
  assert(format !== 'md' || !features.has('component'), 'Plain Markdown holds no components');
  const needed = format === 'mdx' ? facts.mdx : format === 'mdoc' ? facts.markdoc : true;
  return { format, features, integrationMissing: facts.read && !needed };
}

/** The capabilities of a field over an entry file, or plain Markdown where the file is unknown. */
export function richCapabilitiesOf(file: string | undefined, facts: RichProjectFacts): RichCapabilities {
  const format = file === undefined ? undefined : richFormatOf(file);
  return format === undefined ? capabilitiesFor('md', facts) : capabilitiesFor(format, facts);
}

// Lines of pasted text that are a construct of their own. Checked on the text a paste brings, never on the body: a body
// that already holds one keeps it (the reader keeps it byte for byte), but nothing new of that kind comes in.
const ESM_LINE = /^(?:import\s+(?:[\w*{][^'"\n]*from\s*)?['"]|export\s+(?:const|let|var|function|async|class|default|\{|\*))/m;
const COMPONENT_TAG = /<[A-Z][\w.]*(?=[\s/>])/;
const HTML_COMMENT = /<!--/;
const HTML_TAG = /<\/?[a-z][a-z0-9-]*(?:\s[^<>]*)?\/?>/;
const MDX_EXPRESSION = /\{(?!%)[^{}\n]*\}/;
const MDX_COMMENT = /\{\s*\/\*/;

/** The constructs a paste can bring that a format may refuse. */
export type RefusedConstruct = Extract<RichFeature, 'esm' | 'component' | 'htmlComment' | 'html' | 'expression'>;

/**
 * The first construct in pasted text the body cannot hold, in the order a reader would name them; undefined when the
 * paste is welcome. Code in backticks is text, not a construct, so it is skipped.
 */
export function refusedConstruct(text: string, capabilities: RichCapabilities): RefusedConstruct | undefined {
  const prose = withoutCode(text);
  const checks: readonly (readonly [RefusedConstruct, RegExp])[] = [
    ['esm', ESM_LINE],
    ['component', COMPONENT_TAG],
    ['htmlComment', HTML_COMMENT],
    ['html', HTML_TAG],
  ];
  for (const [feature, pattern] of checks) {
    if (!capabilities.features.has(feature) && pattern.test(prose)) {
      return feature;
    }
  }
  // An MDX comment or expression only means one in MDX's own syntax; elsewhere braces are text. It is refused only in
  // Markdoc, whose `{` starts nothing but whose site would show the braces the author meant as code.
  if (capabilities.format === 'mdoc' && (MDX_COMMENT.test(prose) || MDX_EXPRESSION.test(prose))) {
    return 'expression';
  }
  return undefined;
}

// The text with fenced blocks and code spans blanked, so `<div>` written as code is never read as HTML.
function withoutCode(text: string): string {
  return text.replace(/^(`{3,}|~{3,})[^\n]*\n[\s\S]*?(?:^\1[^\n]*$|$(?![\s\S]))/gm, '').replace(/(`+)[^`]*?\1/g, '');
}

// The config's own words for the facts above. Read from the text without running it: a config is code, and these are
// the names an integration or plugin is imported by, which a config states plainly.
const MDX_IMPORT = /from\s+['"]@astrojs\/mdx['"]/;
const MARKDOC_IMPORT = /from\s+['"]@astrojs\/markdoc['"]/;
const MARKDOC_HTML = /markdoc\s*\(\s*\{[^)]*\ballowHTML\s*:\s*true/;
const HEADING_ID_PLUGINS = /['"](?:remark-heading-id|remark-custom-heading-id|rehype-slug-custom-id|remark-heading-attrs|remark-attributes)['"]/;

/** The facts an astro.config's text states. */
export function projectFactsFrom(configText: string): RichProjectFacts {
  return {
    read: true,
    mdx: MDX_IMPORT.test(configText),
    markdoc: MARKDOC_IMPORT.test(configText),
    markdocHTML: MARKDOC_HTML.test(configText),
    headingIdPlugin: HEADING_ID_PLUGINS.test(configText),
  };
}
