// Goal: find every place the app would show the browser's native tooltip. The rule (AGENTS.md "Tooltips") is that hover
// text is always the app's own tip, `data-tooltip` read by src/ui/GlobalTooltip.tsx, never a `title`: the native box is
// drawn by the operating system, cannot be themed, waits its own delay and covers the app's own tips.
// Method: parse each .ts and .tsx file with the TypeScript compiler and report (1) a `title` attribute on a DOM element in
// JSX, `title=""` included, since the blank now lives on `data-tooltip=""`; (2) a `<title>` element in JSX, which an SVG
// shows as hover text; (3) a `.title = …` assignment or a `setAttribute('title', …)` call on an element; (4) ` title="` in
// markup built in a string (TokenField's chip HTML); (5) `title` in an `attributes` object handed to the DOM (CodeMirror's
// decorations, as MergeResultEditor had). A component's
// `title` prop is not reported: it is a heading (Section, PanelHeader), and a component that forwards DOM attributes omits
// `title` from its props type (TreeDragDrop, AutoTextarea), so the compiler rejects it there. The allowed cases:
// an iframe's `title` is its accessible name and the browser never shows it on hover, and `document.title` is the window's
// name. The scan is lexical, so it stays fast enough to run on every file in every gate.
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

export interface NativeTitle {
  /** Repository-relative path, written with `/`. */
  readonly file: string;
  /** One-based line of the title. */
  readonly line: number;
  /** What was found. */
  readonly reason: 'title-attribute' | 'title-element' | 'title-in-markup' | 'title-property' | 'title-set-attribute';
  /** The element's tag, or the receiver's text for a property or a call. */
  readonly tag: string;
}

/** DOM elements whose `title` is an accessible name the browser does not show on hover. */
export const TITLE_TAGS_ALLOWED: ReadonlySet<string> = new Set(['iframe']);

/** Receivers whose `.title` is not an element's tooltip. */
const TITLE_RECEIVERS_ALLOWED: ReadonlySet<string> = new Set(['document']);

/** Files whose `.title =` names an iframe (an accessible name, never a tooltip), with why. */
export const TITLE_PROPERTY_FILES_ALLOWED: ReadonlyMap<string, string> = new Map([
  ['src/features/palette/snapshotProducer.ts', 'names the hidden preview iframe for assistive technology'],
]);

/**
 * Files whose `setAttribute('title', …)` writes the person's own content, with why. The rich text editor edits a
 * Markdown image's title (`![alt](src "title")`), which the page keeps as the image's title: the site's markup, never a
 * tooltip of the app. The lint rule holds the same line with its own disable comment.
 */
export const TITLE_SET_ATTRIBUTE_FILES_ALLOWED: ReadonlyMap<string, string> = new Map([
  ['src/ui/richImageEdits.ts', "sets an image's title in the person's rich text content, which the page keeps"],
]);

const FILES_MAX = 12000;
const NODES_MAX = 2_000_000;

/** Every .ts and .tsx file under `root`, sorted, repository-relative. Declaration files are skipped. */
export function listSourceFiles(repository: string, root: string): readonly string[] {
  const found: string[] = [];
  const pending: string[] = [path.join(repository, root)];
  while (pending.length > 0) {
    if (found.length > FILES_MAX) {
      throw new Error(`nativeTitleScan: more than ${FILES_MAX} files under ${root}`);
    }
    const directory = pending.pop();
    if (directory === undefined) {
      break;
    }
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const full = path.join(directory, entry.name);
      if (entry.isDirectory()) {
        if (entry.name !== 'node_modules' && entry.name !== 'vendor') {
          pending.push(full);
        }
      } else if (isSource(entry.name)) {
        found.push(path.relative(repository, full).split(path.sep).join('/'));
      }
    }
  }
  return found.sort();
}

/** The native titles in one file's text. */
export function scanText(file: string, text: string): readonly NativeTitle[] {
  const kind = file.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, kind);
  const found: NativeTitle[] = [];
  for (const node of descendants(source)) {
    checkNode(node, source, found);
  }
  return found;
}

/** The native titles in every source file under the roots. */
export function scanRepository(repository: string, roots: readonly string[]): readonly NativeTitle[] {
  const found: NativeTitle[] = [];
  for (const root of roots) {
    for (const file of listSourceFiles(repository, root)) {
      found.push(...scanText(file, readFileSync(path.join(repository, file), 'utf8')));
    }
  }
  return found;
}

function checkNode(node: ts.Node, source: ts.SourceFile, found: NativeTitle[]): void {
  if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
    const tag = node.tagName.getText(source);
    if (isIntrinsic(tag)) {
      if (tag === 'title') {
        found.push({ file: source.fileName, line: lineOf(node, source), reason: 'title-element', tag });
      } else if (!TITLE_TAGS_ALLOWED.has(tag) && hasTitleAttribute(node, source)) {
        found.push({ file: source.fileName, line: lineOf(node, source), reason: 'title-attribute', tag });
      }
    }
    return;
  }
  if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.EqualsToken) {
    const target = node.left;
    if (ts.isPropertyAccessExpression(target) && target.name.text === 'title') {
      const receiver = target.expression.getText(source);
      if (!TITLE_RECEIVERS_ALLOWED.has(receiver) && !TITLE_PROPERTY_FILES_ALLOWED.has(source.fileName)) {
        found.push({ file: source.fileName, line: lineOf(node, source), reason: 'title-property', tag: receiver });
      }
    }
    return;
  }
  if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && node.expression.name.text === 'setAttribute') {
    const first = node.arguments[0];
    if (first !== undefined && ts.isStringLiteralLike(first) && first.text === 'title' && !TITLE_SET_ATTRIBUTE_FILES_ALLOWED.has(source.fileName)) {
      found.push({ file: source.fileName, line: lineOf(node, source), reason: 'title-set-attribute', tag: node.expression.expression.getText(source) });
    }
    return;
  }
  if (isMarkupText(node) && MARKUP_TITLE.test(node.text)) {
    found.push({ file: source.fileName, line: lineOf(node, source), reason: 'title-in-markup', tag: 'string' });
    return;
  }
  if (ts.isPropertyAssignment(node) && propertyName(node.name) === 'title' && isAttributesObject(node.parent)) {
    found.push({ file: source.fileName, line: lineOf(node, source), reason: 'title-attribute', tag: 'attributes' });
  }
}

// Markup built in a string: ` title="…"` inside an element's opening tag (TokenField's chip HTML did this).
const MARKUP_TITLE = /<[a-z][^<>]*\stitle=["']|^[^<>]*\stitle=["'][^<>]*$/;

function isMarkupText(node: ts.Node): node is ts.StringLiteral | ts.NoSubstitutionTemplateLiteral | ts.TemplateLiteralLikeNode {
  return (
    ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node) || ts.isTemplateHead(node) || ts.isTemplateMiddle(node) || ts.isTemplateTail(node)
  );
}

// The object an editor hands the DOM as attributes: CodeMirror's `Decoration.mark({ attributes: { … } })` and the like.
function isAttributesObject(node: ts.Node): boolean {
  if (ts.isObjectLiteralExpression(node) && ts.isPropertyAssignment(node.parent)) {
    const name = propertyName(node.parent.name);
    return name === 'attributes' || name === 'attrs';
  }
  return false;
}

function propertyName(name: ts.PropertyName): string | undefined {
  if (ts.isIdentifier(name) || ts.isStringLiteral(name)) {
    return name.text;
  }
  return undefined;
}

function hasTitleAttribute(opening: ts.JsxOpeningLikeElement, source: ts.SourceFile): boolean {
  for (const attribute of opening.attributes.properties) {
    if (ts.isJsxAttribute(attribute) && attribute.name.getText(source) === 'title') {
      return true;
    }
  }
  return false;
}

// Every node under `root`, root included, walked with an explicit stack (AGENTS.md §10: iterate, do not recurse).
function descendants(root: ts.Node): readonly ts.Node[] {
  const found: ts.Node[] = [];
  const pending: ts.Node[] = [root];
  while (pending.length > 0) {
    if (found.length > NODES_MAX) {
      throw new Error(`nativeTitleScan: more than ${NODES_MAX} nodes in one file`);
    }
    const node = pending.pop();
    if (node === undefined) {
      break;
    }
    found.push(node);
    ts.forEachChild(node, (child) => {
      pending.push(child);
    });
  }
  return found;
}

function isSource(name: string): boolean {
  if (name.endsWith('.d.ts')) {
    return false;
  }
  return name.endsWith('.ts') || name.endsWith('.tsx');
}

function isIntrinsic(tag: string): boolean {
  const first = tag.charAt(0);
  return first.length > 0 && first === first.toLowerCase() && !tag.includes('.') && !tag.includes(':');
}

function lineOf(node: ts.Node, source: ts.SourceFile): number {
  return source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;
}
