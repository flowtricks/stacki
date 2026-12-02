// The Site settings screen's Hosting edits to astro.config: the hosting mode (`output`) and the adapter taken out or
// switched for another. Adding an adapter is renderingConfig.ts's `addAdapter`, the one the Page settings dialog
// uses; this file only adds what the site-wide rows need beside it. Every edit is a small insertion or removal at
// parser positions (../astroConfig/configEdit.ts), read back, and refused (undefined) when it cannot be confirmed:
// a config built by code, a spread that may set the key, an `output` or `adapter` written as code.
import ts from 'typescript';
import { assert } from '../../../shared/core/assert';
import { ADAPTER_PACKAGES, type RenderingAdapter, type RenderingMode } from '../../../shared/properties/pageRendering';
import { adapterOfPackage } from '../../../shared/properties/siteHosting';
import { effectiveProperty, hasSpread, identifierUses, readConfigTree, settingOf, type ConfigTree } from '../astroConfig/configAst';
import { addProperties, applied, quoted, removeProperty, styleOf, type TextEdit } from '../astroConfig/configEdit';
import { innermost } from '../astroConfig/configPaths';
import { addAdapter, readProjectRendering } from './renderingConfig';

/** The adapter the config switches on, when it is one Stacki installs: `adapter: vercel()` with `vercel` imported. */
export interface WrittenAdapter {
  readonly adapter: RenderingAdapter;
  readonly binding: string;
  readonly property: ts.ObjectLiteralElementLike;
  readonly declaration: ts.ImportDeclaration;
}

/** The config's adapter as one Stacki can take out or switch; undefined when none is set, or it is not one of them. */
export function writtenAdapter(tree: ConfigTree): WrittenAdapter | undefined {
  const options = tree.options;
  if (options === undefined) {
    return undefined;
  }
  const found = effectiveProperty(tree, options, 'adapter');
  if (found.kind !== 'property' || !ts.isPropertyAssignment(found.property)) {
    return undefined;
  }
  const call = innermost(found.property.initializer);
  if (!ts.isCallExpression(call) || !ts.isIdentifier(call.expression)) {
    return undefined;
  }
  const binding = call.expression.text;
  const declaration = tree.source.statements.find(
    (statement): statement is ts.ImportDeclaration =>
      ts.isImportDeclaration(statement) && statement.importClause?.name?.text === binding && ts.isStringLiteral(statement.moduleSpecifier),
  );
  const module = declaration !== undefined && ts.isStringLiteral(declaration.moduleSpecifier) ? declaration.moduleSpecifier.text : undefined;
  const adapter = module === undefined ? undefined : adapterOfPackage(module);
  if (declaration === undefined || adapter === undefined) {
    return undefined;
  }
  return { adapter, binding, property: found.property, declaration };
}

/** The config with `output` written for `mode`: taken out for "once" (Astro's default), `'server'` for "each visit". */
export function setOutput(text: string, mode: RenderingMode): string | undefined {
  const tree = readConfigTree(text);
  const options = tree?.options;
  if (tree === undefined || options === undefined) {
    return undefined;
  }
  const setting = settingOf(tree, options, 'output');
  const found = effectiveProperty(tree, options, 'output');
  if (setting.kind === 'code' || found.kind === 'code') {
    return undefined;
  }
  let edit: TextEdit | undefined;
  if (mode === 'static') {
    // `static` and Astro 4's `hybrid` both build pages once: the line goes, and Astro's default applies.
    edit = found.kind === 'property' ? removeProperty(text, options, tree, found.property) : undefined;
  } else if (found.kind === 'property') {
    if (!ts.isPropertyAssignment(found.property)) {
      return undefined;
    }
    const value = found.property.initializer;
    edit =
      setting.kind === 'value' && setting.value === 'server'
        ? undefined
        : { start: value.getStart(tree.source), end: value.end, text: quoted('server', styleOf(text)) };
  } else {
    if (hasSpread(options)) {
      return undefined;
    }
    edit = addProperties(text, options, tree, [`output: ${quoted('server', styleOf(text))}`], styleOf(text));
  }
  const written = edit === undefined ? text : applied(text, [edit]);
  // Read back: the config must say exactly the chosen mode, as plain data.
  return readProjectRendering(written).output === mode ? written : undefined;
}

/** The config with its adapter and the adapter's import taken out (the import stays when anything else uses it). */
export function removeAdapter(text: string): string | undefined {
  const tree = readConfigTree(text);
  const options = tree?.options;
  if (tree === undefined || options === undefined) {
    return undefined;
  }
  const written = writtenAdapter(tree);
  if (written === undefined) {
    return undefined;
  }
  const edits: TextEdit[] = [removeProperty(text, options, tree, written.property)];
  const declaration = written.declaration;
  const alone = declaration.importClause?.namedBindings === undefined;
  const uses = identifierUses(tree, written.binding);
  // Two uses: the import's own name and the call. Anything more is the person's, and the import stays for it.
  if (alone && uses === 2) {
    const start = declaration.getStart(tree.source);
    const lineEnd = /^[ \t]*\r?\n/.exec(text.slice(declaration.end))?.[0].length ?? 0;
    edits.push({ start, end: declaration.end + lineEnd, text: '' });
  }
  const after = applied(text, edits);
  assert(after !== text, 'A removed adapter changes the config');
  return readProjectRendering(after).adapter === 'none' ? after : undefined;
}

/** The config with its adapter switched for `adapter`: the old one taken out, the new one added as Page settings adds it. */
export function switchAdapter(text: string, adapter: RenderingAdapter): string | undefined {
  const removed = removeAdapter(text);
  if (removed === undefined) {
    return undefined;
  }
  const added = addAdapter(removed, ADAPTER_PACKAGES[adapter]);
  if (added === undefined) {
    return undefined;
  }
  const tree = readConfigTree(added);
  return tree !== undefined && writtenAdapter(tree)?.adapter === adapter ? added : undefined;
}
