// Where a disable comment goes when the panel silences one finding (docs/lint-audits.md, "Silencing"), and its text.
// Each tool's own comment, so the tool on the command line agrees with Stacki; never anything of Stacki's.
//
// Just this spot: a `-disable-next-line` comment on a new line above the finding's line, in the form that place takes:
//   - code (a .js/.ts file, an .astro frontmatter or `<script>`): `// eslint-disable-next-line rule -- why`;
//   - CSS (a stylesheet, an .astro `<style>`): `/* stylelint-disable-next-line rule -- why */`;
//   - .astro markup: `{/* eslint-disable-next-line rule -- why */}`, which Astro renders as nothing;
//   - code inside a markup expression (`{items.map(…)}`): `/* eslint-disable-next-line rule -- why */`;
//   - a line inside an opening tag (an attribute on a line of its own): no comment is valid there for both Astro and
//     ESLint (`{/* */}` breaks ESLint's parser, a bare `/* */` renders as attributes), so the element is wrapped in
//     `{/* eslint-disable rule */}` … `{/* eslint-enable rule */}`, each in the markup around it.
// Checked against the real tools and Astro's compiler (the lintSilence tests). A line inside a string, a template, a
// comment, `<pre>`, `<textarea>` or `is:raw` content (where a new line would change what renders), or a place the tool
// does not read, has no safe spot: `unsupported`, and the panel offers the whole file instead.
//
// This whole file: a `-disable` comment where the tool starts reading the part that holds the finding. ESLint and
// Oxlint read an .astro file's frontmatter (with its markup, for ESLint) and each `<script>` apart, and a comment in
// one never reaches another; a comment in a part where the rule finds nothing would itself be reported as an unused
// directive (on by default since ESLint 9). So it goes at the start of the finding's own part: the
// frontmatter (added for ESLint when the file has none) for the frontmatter and markup, or the finding's `<script>`.
// Stylelint's ranges run by line over the whole file, so it goes at the start of the first `<style>`. A stylesheet
// takes it after any `@charset`, a script after any shebang.
import * as path from 'node:path';
import { err, ok } from '../../../shared/core/result';
import type { LintOperation, LintResult, LintSilenceTool } from '../../../shared/properties/lintAudits/lintAuditsTypes';
import { directiveText } from '../../../shared/properties/lintAudits/lintSilences';
import { readFence } from '../../parse/astroFence';
import { skipStringOrComment } from '../../parse/astroLexical';
import { parseTemplateTree, type TemplateNode, type TemplateTag } from '../../parse/astroTemplateTree';

/** The silence to write: the rule, its file (whose extension says what it holds), the finding's 1-based line, the scope and why. */
export type SilenceRequest = Pick<Extract<LintOperation, { kind: 'silence' }>, 'tool' | 'ruleId' | 'file' | 'line' | 'scope' | 'reason'>;

/** The file's text with the disable comment written in; `unsupported` when no safe place exists for this scope. */
export function silencedText(text: string, request: SilenceRequest): LintResult<string> {
  const kind = fileKind(request.file);
  if (kind === undefined) {
    return unsupported();
  }
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  return request.scope === 'line' ? lineSilence(text, request, kind, eol) : fileSilence(text, request, kind, eol);
}

// ----- just this spot -----

type FileKind = 'astro' | 'script' | 'jsx' | 'css';

const SCRIPT_EXTENSIONS = new Set(['.js', '.mjs', '.cjs', '.ts', '.mts', '.cts']);
const JSX_EXTENSIONS = new Set(['.jsx', '.tsx']);
const CSS_EXTENSIONS = new Set(['.css', '.scss', '.less', '.pcss', '.postcss']);

function fileKind(file: string): FileKind | undefined {
  const extension = path.posix.extname(file).toLowerCase();
  if (extension === '.astro') {
    return 'astro';
  }
  if (SCRIPT_EXTENSIONS.has(extension)) {
    return 'script';
  }
  if (JSX_EXTENSIONS.has(extension)) {
    return 'jsx';
  }
  return CSS_EXTENSIONS.has(extension) ? 'css' : undefined;
}

/** What surrounds the start of a line, as far as a comment placed there is concerned. */
type Place =
  | { readonly kind: 'code' }
  | { readonly kind: 'css' }
  | { readonly kind: 'markup' }
  | { readonly kind: 'expression' }
  | { readonly kind: 'in-tag'; readonly tag: TemplateTag }
  | { readonly kind: 'none' };

function unsupported(): LintResult<never> {
  return err({ code: 'unsupported', detail: 'silence-place' });
}

function lineSilence(text: string, request: SilenceRequest, kind: FileKind, eol: string): LintResult<string> {
  const lineStart = lineStartOf(text, request.line);
  if (lineStart === undefined) {
    return err({ code: 'changed', detail: request.file });
  }
  const place = placeAt(text, lineStart, kind);
  const indent = /^[ \t]*/.exec(text.slice(lineStart))?.[0] ?? '';
  const directive = directiveText(request.tool, 'disable-next-line', [request.ruleId], request.reason);
  const insert = (comment: string): string => `${text.slice(0, lineStart)}${indent}${comment}${eol}${text.slice(lineStart)}`;
  switch (place.kind) {
    case 'code':
      return request.tool === 'stylelint' ? unsupported() : ok(insert(`// ${directive}`));
    case 'css':
      return request.tool === 'stylelint' ? ok(insert(`/* ${directive} */`)) : unsupported();
    case 'markup':
      return request.tool === 'eslint' ? ok(insert(`{/* ${directive} */}`)) : unsupported();
    case 'expression':
      return request.tool === 'eslint' ? ok(insert(`/* ${directive} */`)) : unsupported();
    case 'in-tag':
      return request.tool === 'eslint' ? wrapTag(text, place.tag, request, eol) : unsupported();
    case 'none':
      return unsupported();
    default: {
      const exhaustive: never = place;
      return exhaustive;
    }
  }
}

/** Where the start of a line is: decided per file kind, then (for .astro) by the template's tree. */
function placeAt(text: string, offset: number, kind: FileKind): Place {
  switch (kind) {
    case 'script':
      return insideLiteral(text, 0, offset) ? { kind: 'none' } : { kind: 'code' };
    case 'jsx':
      // JSX text and attributes take other comments than code; telling them apart needs a JSX parse, so only a line
      // that plainly starts code (not markup, not a string) gets a comment, and every other line has the whole file.
      return insideLiteral(text, 0, offset) || /^\s*[<>{}]/.test(text.slice(offset, text.indexOf('\n', offset) + 1)) ? { kind: 'none' } : { kind: 'code' };
    case 'css':
      return insideCssComment(text, 0, offset) ? { kind: 'none' } : { kind: 'css' };
    case 'astro':
      return astroPlace(text, offset);
    default: {
      const exhaustive: never = kind;
      return exhaustive;
    }
  }
}

function astroPlace(text: string, offset: number): Place {
  const fence = readFence(text);
  if (fence.kind === 'unreadable') {
    return { kind: 'none' };
  }
  if (fence.kind === 'fence') {
    if (offset < fence.codeStart) {
      return { kind: 'none' };
    }
    if (offset <= fence.codeEnd) {
      return insideLiteral(text, fence.codeStart, offset) ? { kind: 'none' } : { kind: 'code' };
    }
  }
  const tree = parseTemplateTree(text);
  if (!tree.ok) {
    return { kind: 'none' };
  }
  return templatePlace(text, tree.value.root, offset, tree.value.nodeCount);
}

const PREFORMATTED = new Set(['pre', 'textarea', 'listing', 'plaintext', 'xmp']);
const RAW_TEXT = new Set(['script', 'style']);

/**
 * The place `offset` is in, walking down from the root: at each level the last child that starts before it holds it
 * (a child that starts exactly there comes after the new line, so the parent's place is the one). The walk visits at
 * most every node once, so its bound is the tree's own size.
 */
function templatePlace(text: string, root: TemplateNode, offset: number, nodeCount: number): Place {
  let container: TemplateNode = root;
  for (let depth = 0; depth <= nodeCount; depth += 1) {
    const children: readonly TemplateNode[] = 'children' in container ? container.children : [];
    const holder = [...children].reverse().find((child) => child.start < offset);
    const here: Place = container.type === 'expression' ? { kind: 'expression' } : { kind: 'markup' };
    if (holder === undefined) {
      return here;
    }
    switch (holder.type) {
      case 'text':
        if (container.type === 'expression') {
          return insideLiteral(text, holder.start, offset) ? { kind: 'none' } : here;
        }
        return here;
      case 'comment':
      case 'doctype':
        // Past a comment's end the line is the container's again; inside one, nothing may be placed.
        return offset < holder.start + holder.value.length + 7 ? { kind: 'none' } : here;
      case 'expression':
        container = holder;
        continue;
      case 'root':
        return { kind: 'none' };
      case 'element':
      case 'component':
      case 'custom-element':
      case 'fragment': {
        if (offset < holder.openEnd) {
          return { kind: 'in-tag', tag: holder };
        }
        const name = holder.name.toLowerCase();
        if (PREFORMATTED.has(name) || holder.attributes.some((attribute) => attribute.name === 'is:raw')) {
          return { kind: 'none' };
        }
        if (RAW_TEXT.has(name)) {
          return rawPlace(text, holder, offset);
        }
        if (holder.children.length === 0) {
          // A void or self-closing element ends at its `>`: what follows is its parent's.
          return here;
        }
        container = holder;
        continue;
      }
      default: {
        const exhaustive: never = holder;
        return exhaustive;
      }
    }
  }
  return { kind: 'none' };
}

/** Inside a `<script>` (JavaScript only) or a `<style>` block. */
function rawPlace(text: string, tag: TemplateTag, offset: number): Place {
  const [content] = tag.children;
  if (content === undefined || content.type !== 'text' || offset > content.start + content.value.length) {
    return { kind: 'none' };
  }
  if (tag.name.toLowerCase() === 'style') {
    return insideCssComment(text, tag.openEnd, offset) ? { kind: 'none' } : { kind: 'css' };
  }
  if (!javaScriptBlock(tag)) {
    return { kind: 'none' };
  }
  return insideLiteral(text, tag.openEnd, offset) ? { kind: 'none' } : { kind: 'code' };
}

/** A `<script>` that holds JavaScript: no `type`, or a JavaScript or module one (never JSON data). */
function javaScriptBlock(tag: TemplateTag): boolean {
  const type = tag.attributes.find((attribute) => attribute.name.toLowerCase() === 'type');
  if (type === undefined) {
    return true;
  }
  return /^(?:module|text\/javascript|application\/javascript|text\/typescript)$/i.test(type.value.trim());
}

/**
 * The finding is on a line inside an opening tag: the element is wrapped in a disable and an enable comment, each in
 * the markup around it. Refused when either place is not plain markup or code.
 */
function wrapTag(text: string, tag: TemplateTag, request: SilenceRequest, eol: string): LintResult<string> {
  const startLine = text.lastIndexOf('\n', tag.start - 1) + 1;
  const tagEndLineEnd = text.indexOf('\n', tag.openEnd - 1);
  const afterLine = tagEndLineEnd < 0 ? text.length : tagEndLineEnd + 1;
  const before = astroPlace(text, startLine);
  const after = afterLine >= text.length ? before : astroPlace(text, afterLine);
  const form = (place: Place, comment: string): string | undefined =>
    place.kind === 'markup' ? `{/* ${comment} */}` : place.kind === 'expression' ? `/* ${comment} */` : undefined;
  const disable = form(before, directiveText(request.tool, 'disable', [request.ruleId], request.reason));
  const enable = form(after, directiveText(request.tool, 'enable', [request.ruleId], undefined));
  if (disable === undefined || enable === undefined) {
    return unsupported();
  }
  const indent = /^[ \t]*/.exec(text.slice(startLine))?.[0] ?? '';
  const tail = afterLine >= text.length && !text.endsWith('\n') ? `${eol}${indent}${enable}${eol}` : `${indent}${enable}${eol}`;
  return ok(`${text.slice(0, startLine)}${indent}${disable}${eol}${text.slice(startLine, afterLine)}${tail}${text.slice(afterLine)}`);
}

// ----- this whole file -----

function fileSilence(text: string, request: SilenceRequest, kind: FileKind, eol: string): LintResult<string> {
  const comment = `/* ${directiveText(request.tool, 'disable', [request.ruleId], request.reason)} */`;
  switch (kind) {
    case 'script':
    case 'jsx': {
      if (request.tool === 'stylelint') {
        return unsupported();
      }
      const at = text.startsWith('#!') ? text.indexOf('\n') + 1 : text.startsWith('\uFEFF') ? 1 : 0;
      return ok(at === 0 && text.startsWith('#!') ? `${text}${eol}${comment}${eol}` : `${text.slice(0, at)}${comment}${eol}${text.slice(at)}`);
    }
    case 'css': {
      if (request.tool !== 'stylelint') {
        return unsupported();
      }
      const charset = /^\uFEFF?@charset[^;]*;[ \t]*\r?\n?/.exec(text);
      const at = charset === null ? (text.startsWith('\uFEFF') ? 1 : 0) : charset[0].length;
      return ok(`${text.slice(0, at)}${comment}${eol}${text.slice(at)}`);
    }
    case 'astro': {
      const findingAt = lineStartOf(text, request.line);
      return findingAt === undefined ? err({ code: 'changed', detail: request.file }) : astroFileSilence(text, request.tool, findingAt, comment, eol);
    }
    default: {
      const exhaustive: never = kind;
      return exhaustive;
    }
  }
}

function astroFileSilence(text: string, tool: LintSilenceTool, findingAt: number, comment: string, eol: string): LintResult<string> {
  const fence = readFence(text);
  if (fence.kind === 'unreadable') {
    return unsupported();
  }
  const tree = parseTemplateTree(text);
  if (!tree.ok) {
    return unsupported();
  }
  const blocks = rawBlocks(tree.value.root, tree.value.nodeCount);
  const insert = (at: number, inserted: string): LintResult<string> => ok(`${text.slice(0, at)}${inserted}${text.slice(at)}`);
  if (tool === 'stylelint') {
    const [first] = blocks.filter((block) => block.name.toLowerCase() === 'style');
    if (first === undefined) {
      return unsupported();
    }
    const at = blockInsert(text, first, comment, eol);
    return insert(at.at, at.text);
  }
  const script = blocks.find((block) => block.name.toLowerCase() === 'script' && block.openEnd <= findingAt && findingAt <= blockEnd(block));
  if (script !== undefined) {
    if (!javaScriptBlock(script)) {
      return unsupported();
    }
    const at = blockInsert(text, script, comment, eol);
    return insert(at.at, at.text);
  }
  if (fence.kind === 'fence') {
    return insert(fence.codeStart, `${comment}${eol}`);
  }
  // Oxlint reads no markup: a finding of its outside a script and with no frontmatter has no part to silence.
  return tool === 'eslint' ? insert(text.startsWith('\uFEFF') ? 1 : 0, `---${eol}${comment}${eol}---${eol}`) : unsupported();
}

/** Where a raw block's text ends: its one text child's end, or its opening tag's when it is empty. */
function blockEnd(block: TemplateTag): number {
  const [content] = block.children;
  return content !== undefined && content.type === 'text' ? content.start + content.value.length : block.openEnd;
}

/** A comment at the start of a block's content, on a line of its own when the content starts on a new line. */
function blockInsert(text: string, block: TemplateTag, comment: string, eol: string): { readonly at: number; readonly text: string } {
  const newline = text.startsWith('\r\n', block.openEnd) ? 2 : text.startsWith('\n', block.openEnd) ? 1 : 0;
  if (newline === 0) {
    return { at: block.openEnd, text: ` ${comment} ` };
  }
  const contentStart = block.openEnd + newline;
  const indent = /^[ \t]*/.exec(text.slice(contentStart))?.[0] ?? '';
  return { at: contentStart, text: `${indent}${comment}${eol}` };
}

/** Every `<script>` and `<style>` element of the template, in order; the walk is bounded by the tree's node count. */
function rawBlocks(root: TemplateNode, nodeCount: number): readonly TemplateTag[] {
  const found: TemplateTag[] = [];
  const pending: TemplateNode[] = [root];
  for (let visited = 0; visited <= nodeCount; visited += 1) {
    const node = pending.shift();
    if (node === undefined) {
      break;
    }
    if (node.type === 'element' && RAW_TEXT.has(node.name.toLowerCase())) {
      found.push(node);
      continue;
    }
    if ('children' in node) {
      pending.unshift(...node.children);
    }
  }
  return found;
}

// ----- text helpers -----

/** The offset where 1-based `line` starts; undefined past the file's last line. */
function lineStartOf(text: string, line: number): number | undefined {
  let offset = 0;
  for (let current = 1; current < line; current += 1) {
    const newline = text.indexOf('\n', offset);
    if (newline < 0) {
      return undefined;
    }
    offset = newline + 1;
  }
  return offset;
}

/** Whether `offset` falls inside a string, a template or a comment of the code that starts at `from`. */
function insideLiteral(text: string, from: number, offset: number): boolean {
  // Each step moves forward by at least one character, so the walk ends by `offset`.
  for (let position = from; position < offset; position += 1) {
    const skipped = skipStringOrComment(text, position);
    if (skipped > position) {
      if (skipped > offset) {
        return true;
      }
      position = skipped - 1;
    }
  }
  return false;
}

/** Whether `offset` falls inside a CSS comment or string of the stylesheet that starts at `from`. */
function insideCssComment(text: string, from: number, offset: number): boolean {
  for (let position = from; position < offset; position += 1) {
    const character = text.charAt(position);
    let end = position;
    if (text.startsWith('/*', position)) {
      const close = text.indexOf('*/', position + 2);
      end = close < 0 ? text.length : close + 2;
    } else if (character === '"' || character === "'") {
      const close = text.indexOf(character, position + 1);
      end = close < 0 ? position : close + 1;
    }
    if (end > position) {
      if (end > offset) {
        return true;
      }
      position = end - 1;
    }
  }
  return false;
}
