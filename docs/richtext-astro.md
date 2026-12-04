# Rich text and Astro content: what a body can hold

The CMS rich text field (`src/ui/MarkdownField.tsx` over `src/ui/HtmlField.tsx`) edits
the body of a content entry. This page lists every content feature Astro gives a
`.md`, `.mdx` or `.mdoc` body, its syntax, and whether the editor supports it. The
agents that extend the editor build from this table: update the **Editor** column in
the change that adds a feature.

Checked against the docs for Astro 7 (docs.astro.build, December 2026) and against the
installed packages of the reference project: `astro@7.3.8`, `@astrojs/markdown-satteri@0.4.3`,
`shiki@4.5.0`, `github-slugger@2.0.0`. MDX rules are from mdxjs.com ("What is MDX").

## How Astro renders a body

- **Processor.** Since Astro 7 the default Markdown processor is **Sätteri** (Rust,
  `@astrojs/markdown-satteri`); `unified` (`@astrojs/markdown-remark`, remark and rehype)
  is the opt-in alternative. `markdown.processor` picks one; MDX may pick its own.
- **Config.** unified: `remarkPlugins`, `rehypePlugins`, `gfm`, `smartypants`, `remarkRehype`.
  Sätteri: `mdastPlugins`, `hastPlugins`, `features` (`gfm`, `smartPunctuation`).
  Both: `syntaxHighlight` (`'shiki'` default, `'prism'`, `false`, or
  `{ type, excludeLangs }`) and `shikiConfig` (`theme`, `themes`, `langs`, `langAlias`,
  `wrap`, `defaultColor`, `transformers`).
- **GFM is on by default**: tables, strikethrough, task lists, footnotes, literal autolinks.
- **Smart punctuation is on by default** (quotes, dashes, ellipses). It changes only the
  rendered output, never the source, so the editor writes plain `"`, `--`, `...`.
- **Heading ids**: every `h1`–`h6` gets an `id` from `github-slugger` over the heading's
  text, unique within the document (`intro`, `intro-1`, …). An id a plugin or raw HTML
  already set is kept (`existingId` wins). MDX headings that read `{frontmatter.x}` are
  slugged from the resolved value.
- **Code blocks** are highlighted by Shiki (`github-dark`) unless `syntaxHighlight` says
  otherwise; `math` is never highlighted (`defaultExcludeLanguages`). The fence's info
  string after the language is passed to Shiki as `meta` (`title="x"`, `{1,3}`).

## Formats

| Format | File | Needs | Notes |
|---|---|---|---|
| Markdown | `.md` (also `.markdown`, `.mdown`, `.mkdn`, `.mkd`, `.mdwn`) | nothing | CommonMark + GFM + raw HTML |
| MDX | `.mdx` | `@astrojs/mdx` in `integrations` | Markdown + JSX + ESM; a collection loads `.mdx` only with the integration |
| Markdoc | `.mdoc` | `@astrojs/markdoc` in `integrations` | content collections only; HTML only with `allowHTML: true` |

## Feature table

**Editor**: ✅ edited as what it is · 🔒 kept byte for byte, shown as its source · ✍️
text survives but is edited as plain text · ❌ not offered (refused on paste) · — not
possible in that format. **Owner**: the branch that builds the missing part.

### Blocks

| Feature | `.md` | `.mdx` | `.mdoc` | Syntax | Editor | Owner |
|---|---|---|---|---|---|---|
| Paragraph | ✓ | ✓ | ✓ | text, blank line between | ✅ | |
| Heading, ATX | ✓ | ✓ | ✓ | `# H1` … `###### H6` | ✅ | |
| Heading, setext | ✓ | ✓ | ✓ | `Title` / `===` or `---` | ✅ (kept style) | |
| Heading id (generated) | ✓ | ✓ | ✓ | github-slugger of the text | ✅ shown on hover, copy link | core |
| Heading id (custom) | plugin | plugin | `{% #id %}` | `## Title {#id}` with `remark-heading-id` / `rehype-slug-custom-id`; `<h2 id="x">` raw HTML | ✅ read-only | core |
| Block quote | ✓ | ✓ | ✓ | `> text` | ✅ | |
| Bullet list | ✓ | ✓ | ✓ | `-`, `*`, `+` | ✅ (kept marker) | |
| Ordered list | ✓ | ✓ | ✓ | `1.` or `1)` | ✅ | |
| Task list item | ✓ GFM | ✓ GFM | — | `- [ ]`, `- [x]` | ✅ (GFM fields) | media |
| Thematic break | ✓ | ✓ | ✓ | `---`, `***`, `___` | ✅ (kept style) | |
| Fenced code block | ✓ | ✓ | ✓ | ` ```lang meta ` … ` ``` `, `~~~` | ✅ language picker, highlighting, info string and fence kept | core |
| Indented code block | ✓ | — (a paragraph in MDX) | ✓ (unless `ignoreIndentation`) | four spaces | ✅ shown as code, written back as it was | |
| Table | ✓ GFM | ✓ GFM | — (use a tag) | pipes, `---` delimiter row, `:` alignment | ✅ (GFM fields, rows kept) | media |
| Footnote definition | ✓ GFM | ✓ GFM | — | `[^1]: Note` | 🔒 | media |
| Link reference definition | ✓ | ✓ | ✓ | `[label]: https://… "title"` | 🔒 (links through it are written back through it) | |
| Raw HTML block | ✓ | as JSX (`<br />`, no comments) | only with `allowHTML` | `<div>…</div>` | ✅ HTML block: highlighted code, preview when not focused, bytes kept | core |
| HTML comment | ✓ | — (use `{/* … */}`) | — | `<!-- … -->` | 🔒 in `.md`; ❌ paste into `.mdx`/`.mdoc` | core |
| Image (Markdown) | ✓ | ✓ | ✓ | `![alt](./a.png "title")` relative to the entry, `/public` path or URL | ✅ (project images) | media |
| `<Image />` / `<Picture />` | — | ✓ after `import { Image } from 'astro:assets'` | via a `nodes.image` override or tag | `<Image src={hero} alt="" />` | 🔒 | mdx |
| Frontmatter | ✓ YAML/TOML | ✓ | ✓ | `---` block | edited as fields, never in the body | |

### Inline

| Feature | `.md` | `.mdx` | `.mdoc` | Syntax | Editor |
|---|---|---|---|---|---|
| Emphasis / strong | ✓ | ✓ | ✓ | `*a*` `_a_` `**a**` `__a__` | ✅ (kept marker) |
| Strikethrough | ✓ GFM | ✓ GFM | ✓ | `~~a~~` | ✅ |
| Inline code | ✓ | ✓ | ✓ | `` `a` `` | ✅ |
| Link | ✓ | ✓ | ✓ | `[a](url "t")`, `[a][ref]`, `[a]` | ✅ (kept spelling) |
| Autolink, angle | ✓ | — | ✓ | `<https://a.b>` | ✅ in `.md` |
| Autolink, literal | ✓ GFM | ✓ GFM | — | `https://a.b`, `www.a.b` | ✍️ text that the site links |
| Hard line break | ✓ | ✓ | ✓ | two spaces or `\` at line end | ✅ |
| Underline, sup, sub, mark, kbd | raw HTML | JSX | `allowHTML` | `<u>`, `<sup>`, `<sub>`, `<mark>`, `<kbd>` | ✅ in `.md`/`.mdx`; not offered in `.mdoc` |
| Inline raw HTML | ✓ | as JSX | `allowHTML` | `<span class="x">a</span>` | 🔒 |
| Footnote reference | ✓ GFM | ✓ GFM | — | `[^1]` | ✍️ | 
| Escapes | ✓ | ✓ (`\<`, `\{` required) | ✓ | `\*` | ✅ |
| Smart punctuation | output only | output only | `typographer` | — | not written into the source |

### Format-only constructs

| Feature | Format | Syntax | Editor | Owner |
|---|---|---|---|---|
| ESM import / export | `.mdx` | `import X from './X.astro'`, `export const a = 1` | 🔒 | mdx |
| JSX component, block or inline | `.mdx` | `<Card title="A">text</Card>` | 🔒 | mdx |
| Expression | `.mdx` | `{frontmatter.title}`, `{/* comment */}` | ✍️ text kept as written | mdx |
| Element override map | `.mdx` | `export const components = { h2: Heading }` | 🔒 | mdx |
| Markdoc tag | `.mdoc` | `{% aside type="tip" %}…{% /aside %}` | 🔒 | later |
| Markdoc variable / function | `.mdoc` | `{% $frontmatter.title %}`, `{% fn("a") %}` | ✍️ | later |
| Markdoc partial | `.mdoc` | `{% partial file="./_a.mdoc" /%}` | 🔒 | later |
| Markdoc annotation | `.mdoc` | `# Title {% #id .class %}` | ✍️ | later |

## Format gating (`src/ui/richTextFormat.ts`)

A field's **format** comes from its entry file's extension; the project's integrations
confirm it (an `.mdx` entry exists only where `@astrojs/mdx` is configured, so the
extension alone is trusted when the integrations cannot be read). The model answers
which features a body can hold; the toolbar shows only those tools, and a paste or
insert of a construct the format cannot hold is refused with a toast:

| Construct pasted | `.md` | `.mdx` | `.mdoc` |
|---|---|---|---|
| `import` / `export` line | refused | ✓ | refused |
| JSX component (`<Card …>`, capitalised) | refused | ✓ | refused |
| HTML comment `<!-- -->` | ✓ | refused | refused |
| Raw HTML element | ✓ | ✓ | refused unless `allowHTML` |
| Markdoc tag `{% %}` | text | text | ✓ |

## Round trip

The reader keeps every block's bytes (`shared/page/markdownRead.ts`); the writer copies
a block back unchanged unless the person edited it (`src/ui/markdownWrite.ts`). A code
block keeps its fence character and length, its indent and its whole info string; an
HTML block keeps its text exactly. Anything this page marks 🔒 is written back byte for
byte, and tests pin that for each format.
