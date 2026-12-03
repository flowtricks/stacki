// Goal: find every `{}` code button drawn anywhere but the shared CodeBraceButton (src/ui/CodeBraceButton.tsx), so the
// app's one way to show or open code keeps one size, glyph, hit area, colour set and tooltip. The copies had drifted
// into four sizes and three looks before the component existed (a 26px filled square in the Settings headers beside a
// 16px quiet glyph in Props).
// Method: parse each .tsx file with the TypeScript compiler, walk the JSX trees and report three shapes:
//   - `icon-only-button`: a `<button>`, or a component named `…Button` or `…Action`, whose only content is a
//     `<BracesIcon>` (whitespace aside). A button with words beside the braces ("Open astro.config") is a labelled
//     action, not the `{}` button, and is not reported;
//   - `icon-prop`: `icon={<BracesIcon …/>}` given to a component named `…Button` or `…Action` (SettingsIconAction drew
//     the Site and Config rows' `{}` this way);
//   - `box-class`: the `{}` box's class, `prop-expr-toggle`, written in a string or template, which draws the look by
//     hand. The component exports the class as CODE_BRACE_BOX_CLASS for the one host toggle that shares its box.
// The allowlist is the component's own file and nothing else. The scan is lexical: a braces icon handed through a
// variable is not seen, which is why the component test pins the look in real layout as well.
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

/** The only file that may draw a `{}` button. */
export const CODE_BRACE_ALLOWED: ReadonlySet<string> = new Set(['src/ui/CodeBraceButton.tsx']);

/** The class the component owns for the `{}` box. */
export const CODE_BRACE_BOX_CLASS = 'prop-expr-toggle';

export interface CodeBraceFinding {
  /** Repository-relative path, written with `/`. */
  readonly file: string;
  /** One-based line of the element or string. */
  readonly line: number;
  readonly reason: 'icon-only-button' | 'icon-prop' | 'box-class';
}

const FILES_MAX = 8000;
const NODES_MAX = 2_000_000;
const ICON = 'BracesIcon';

/** Every .tsx file under `root`, sorted, repository-relative. */
export function listTsxFiles(repository: string, root: string): readonly string[] {
  const found: string[] = [];
  const pending: string[] = [path.join(repository, root)];
  while (pending.length > 0) {
    if (found.length > FILES_MAX) {
      throw new Error(`codeBraceScan: more than ${FILES_MAX} files under ${root}`);
    }
    const directory = pending.pop();
    if (directory === undefined) {
      break;
    }
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const full = path.join(directory, entry.name);
      if (entry.isDirectory()) {
        pending.push(full);
      } else if (entry.name.endsWith('.tsx')) {
        found.push(path.relative(repository, full).split(path.sep).join('/'));
      }
    }
  }
  return found.sort();
}

/** The findings in one file's text; none for an allowlisted file. */
export function scanText(file: string, text: string): readonly CodeBraceFinding[] {
  if (CODE_BRACE_ALLOWED.has(file)) {
    return [];
  }
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const findings: CodeBraceFinding[] = [];
  for (const node of descendants(source)) {
    if (ts.isJsxElement(node) && isButtonTag(node.openingElement.tagName.getText(source)) && onlyBraces(node, source)) {
      findings.push({ file, line: lineOf(node, source), reason: 'icon-only-button' });
    }
    if (ts.isJsxAttribute(node) && node.name.getText(source) === 'icon' && bracesIconProp(node, source)) {
      findings.push({ file, line: lineOf(node, source), reason: 'icon-prop' });
    }
    if ((ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node) || ts.isTemplateHead(node)) && hasBoxClass(node.text)) {
      findings.push({ file, line: lineOf(node, source), reason: 'box-class' });
    }
    if ((ts.isTemplateMiddle(node) || ts.isTemplateTail(node)) && hasBoxClass(node.text)) {
      findings.push({ file, line: lineOf(node, source), reason: 'box-class' });
    }
  }
  return findings;
}

/** The findings in every .tsx file under the roots. */
export function scanRepository(repository: string, roots: readonly string[]): readonly CodeBraceFinding[] {
  const findings: CodeBraceFinding[] = [];
  for (const root of roots) {
    for (const file of listTsxFiles(repository, root)) {
      findings.push(...scanText(file, readFileSync(path.join(repository, file), 'utf8')));
    }
  }
  return findings;
}

// A DOM button, or a component whose name says it is one.
function isButtonTag(tag: string): boolean {
  if (tag === 'button') {
    return true;
  }
  const first = tag.charAt(0);
  if (first.length === 0 || first !== first.toUpperCase()) {
    return false;
  }
  return tag.endsWith('Button') || tag.endsWith('Action');
}

// The element's children are one BracesIcon and whitespace: an icon-only `{}`.
function onlyBraces(element: ts.JsxElement, source: ts.SourceFile): boolean {
  let icons = 0;
  for (const child of element.children) {
    if (ts.isJsxText(child)) {
      if (child.text.trim().length > 0) {
        return false;
      }
    } else if (ts.isJsxSelfClosingElement(child) && child.tagName.getText(source) === ICON) {
      icons += 1;
    } else {
      return false;
    }
  }
  return icons === 1;
}

// `icon={<BracesIcon …/>}` on a button-named component.
function bracesIconProp(attribute: ts.JsxAttribute, source: ts.SourceFile): boolean {
  const owner = attribute.parent.parent;
  if (!ts.isJsxSelfClosingElement(owner) && !ts.isJsxOpeningElement(owner)) {
    return false;
  }
  if (!isButtonTag(owner.tagName.getText(source))) {
    return false;
  }
  const initializer = attribute.initializer;
  if (initializer === undefined || !ts.isJsxExpression(initializer) || initializer.expression === undefined) {
    return false;
  }
  const expression = initializer.expression;
  return ts.isJsxSelfClosingElement(expression) && expression.tagName.getText(source) === ICON;
}

function hasBoxClass(text: string): boolean {
  return text.split(/\s+/).includes(CODE_BRACE_BOX_CLASS);
}

// Every node under `root`, root included, walked with an explicit stack (AGENTS.md §10: iterate, do not recurse).
function descendants(root: ts.Node): readonly ts.Node[] {
  const found: ts.Node[] = [];
  const pending: ts.Node[] = [root];
  while (pending.length > 0) {
    if (found.length > NODES_MAX) {
      throw new Error(`codeBraceScan: more than ${NODES_MAX} nodes in one file`);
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

function lineOf(node: ts.Node, source: ts.SourceFile): number {
  return source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;
}
