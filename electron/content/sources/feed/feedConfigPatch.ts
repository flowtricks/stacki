// The content config's text for feed sources: a collection declared with Stacki's feedLoader() and the feed's fixed
// schema, its link replaced, and the collection taken out again. Built on the same content config engine as the CSV
// source (astroSchemaSyntax.ts): the config is read as TypeScript and never run, every edit is a span the parser
// found, and the rest of the file comes back byte for byte. A config written in a way the engine cannot follow is
// refused as `config-code`, never guessed at.
//
// The schema is written into the config, not imported, so the person sees every field in Review changes and can
// change it there. Dates are text (ISO 8601 when the feed's date could be read, the feed's own words otherwise), so a
// post with an unreadable date never stops a build.
import path from 'node:path';
import ts from 'typescript';

import { assert } from '../../../../shared/core/assert';
import { CODE_INDENT_UNIT, indentUnitOf, withIndentUnit } from '../../../../shared/core/indent';
import { err, ok, type Result } from '../../../../shared/core/result';
import type { FeedIdSource } from '../../../../shared/properties/dataSources/feed/feedRead';
import { SOURCE_LOADER_FILES } from '../../../../shared/properties/cmsSources/sourceKinds';
import { applyEdits, collectionsObject, locate, propertyList, propertyName, type SpanEdit } from '../../astroSchemaSyntax';
import { removeCollection, syntaxErrorsIn, type ConfigRefusal } from '../csvConfigPatch';

/** What a feed collection's declaration states. */
export interface FeedDeclaration {
  readonly collection: string;
  readonly url: string;
  readonly itemsMax: number;
  readonly idFrom: FeedIdSource;
  /** The committed snapshot file, project-relative; undefined for none. */
  readonly snapshot: string | undefined;
}

/** The feed's fixed schema, one line per field, as the loader stores each post (feedItemData). */
export const FEED_SCHEMA_FIELDS = [
  'guid: z.string().optional()',
  'title: z.string()',
  'link: z.string().url().optional()',
  'published: z.string().optional()',
  'updated: z.string().optional()',
  'author: z.string().optional()',
  'summary: z.string().optional()',
  'content: z.string().optional()',
  'categories: z.array(z.string()).default([])',
  'image: z.string().url().optional()',
  'enclosure: z.string().url().optional()',
  'enclosureType: z.string().optional()',
] as const;

const LOADER_NAME = 'feedLoader';
const MODULES = {
  defineCollection: ['astro:content'],
  z: ['astro/zod', 'astro:content', 'zod'],
} as const;

/** A whole new content config holding one feed collection (a project without one). */
export function newFeedConfigText(declaration: FeedDeclaration, configFile: string): string {
  const lines = [
    "import { defineCollection } from 'astro:content';",
    "import { z } from 'astro/zod';",
    `import { ${LOADER_NAME} } from '${loaderSpecifier(configFile)}';`,
    '',
    declarationText(declaration, declaration.collection, { unit: CODE_INDENT_UNIT, quote: "'" }),
    '',
    `export const collections = { ${declaration.collection} };`,
    '',
  ];
  return lines.join('\n');
}

/** The config with the feed collection added beside the others, or why it cannot be. */
export function addFeedCollection(source: string, declaration: FeedDeclaration, configFile: string): Result<string, ConfigRefusal> {
  if (syntaxErrorsIn(source, 'content.config.ts')) {
    return err('config-code');
  }
  const file = ts.createSourceFile('content.config.ts', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const collections = collectionsObject(file);
  const exported = collections === undefined ? undefined : statementOf(collections);
  if (collections === undefined || exported === undefined) {
    return err('config-code');
  }
  if (collections.properties.some((property) => propertyName(property) === declaration.collection)) {
    return err('name-taken');
  }
  const imports = importEdits(file, loaderSpecifier(configFile));
  if (!imports.ok) {
    return imports;
  }
  const constant = [declaration.collection, `${declaration.collection}Collection`].find((name) => !boundAtTop(file, name));
  if (constant === undefined) {
    return err('name-taken');
  }
  const style = { unit: indentUnitOf(source), quote: quoteStyle(file) };
  const entry = constant === declaration.collection ? constant : `${declaration.collection}: ${constant}`;
  const listed = collections.properties.map((property) => property.getText(file));
  const start = exported.getStart(file);
  const text = applyEdits(source, [
    ...imports.value,
    { start, end: start, text: `${declarationText(declaration, constant, style)}\n\n` },
    propertyList(collections, file, [...listed, entry]),
  ]);
  assert(locate(text, declaration.collection).ok, 'An added feed collection is listed in the config it was added to');
  assert(!syntaxErrorsIn(text, 'content.config.ts'), 'An added feed collection leaves the config valid');
  return ok(text);
}

/** The feed link written in the collection's feedLoader() options, replaced; anything but a plain string is code. */
export function replaceFeedUrl(source: string, collection: string, url: string): Result<string, ConfigRefusal> {
  const options = loaderOptions(source, collection);
  if (options === undefined) {
    return err('not-a-source');
  }
  const property = options.object.properties.find((each) => propertyName(each) === 'url');
  if (property === undefined || !ts.isPropertyAssignment(property) || !ts.isStringLiteralLike(property.initializer)) {
    return err('config-code');
  }
  const literal = property.initializer;
  const quote = options.file.text.charAt(literal.getStart(options.file)) === '"' ? '"' : "'";
  const text = applyEdits(source, [{ start: literal.getStart(options.file), end: literal.getEnd(), text: stringText(url, quote) }]);
  assert(feedUrlOf(text, collection) === url, 'A replaced feed link reads back');
  return ok(text);
}

/** The link a feed collection's loader is written with, when it is a plain string. */
export function feedUrlOf(source: string, collection: string): string | undefined {
  const options = loaderOptions(source, collection);
  const property = options?.object.properties.find((each) => propertyName(each) === 'url');
  if (property === undefined || !ts.isPropertyAssignment(property) || !ts.isStringLiteralLike(property.initializer)) {
    return undefined;
  }
  return property.initializer.text;
}

/**
 * The config without the feed collection, and without the feedLoader import when nothing else uses it any more;
 * `loaderUnused` says so, and the caller then removes the loader file too (when it is still as Stacki wrote it).
 */
export function removeFeedCollection(source: string, collection: string): Result<{ readonly text: string; readonly loaderUnused: boolean }, ConfigRefusal> {
  if (loaderOptions(source, collection) === undefined) {
    return err('not-a-source');
  }
  const removed = removeCollection(source, collection);
  if (!removed.ok) {
    return removed;
  }
  const file = ts.createSourceFile('content.config.ts', removed.value.text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  if (identifierUses(file, LOADER_NAME) > 1) {
    return ok({ text: removed.value.text, loaderUnused: false });
  }
  const loaderImport = file.statements.filter(ts.isImportDeclaration).find((statement) => isLoaderModule(moduleOf(statement)));
  if (loaderImport === undefined) {
    return ok({ text: removed.value.text, loaderUnused: identifierUses(file, LOADER_NAME) === 0 });
  }
  const names = importedNames(loaderImport);
  if (names.length > 1) {
    // Something else comes from the loader module too: only the loader's own name goes.
    const bindings = loaderImport.importClause?.namedBindings;
    assert(bindings !== undefined, 'A feed loader import with two names has bindings');
    assert(ts.isNamedImports(bindings), 'A feed loader import names its bindings');
    const kept = bindings.elements.filter((element) => element.name.text !== LOADER_NAME).map((element) => element.getText(file));
    return ok({
      text: applyEdits(file.text, [{ start: bindings.getStart(file), end: bindings.getEnd(), text: `{ ${kept.join(', ')} }` }]),
      loaderUnused: false,
    });
  }
  const end = file.text.charAt(loaderImport.getEnd()) === '\n' ? loaderImport.getEnd() + 1 : loaderImport.getEnd();
  return ok({ text: applyEdits(file.text, [{ start: loaderImport.getStart(file), end, text: '' }]), loaderUnused: true });
}

// --- the declaration ---------------------------------------------------------------------------

function declarationText(declaration: FeedDeclaration, constant: string, style: { readonly unit: string; readonly quote: '"' | "'" }): string {
  const options = [
    `url: ${stringText(declaration.url, style.quote)}`,
    `itemsMax: ${String(declaration.itemsMax)}`,
    `idFrom: ${stringText(declaration.idFrom, style.quote)}`,
    ...(declaration.snapshot === undefined ? [] : [`snapshot: ${stringText(declaration.snapshot, style.quote)}`]),
  ];
  // The schema's fields hold no quoted text, so the config's quote style does not touch them.
  const fields = FEED_SCHEMA_FIELDS.map((field) => `\t\t${field},`);
  const text = [
    `const ${constant} = defineCollection({`,
    `\tloader: ${LOADER_NAME}({ ${options.join(', ')} }),`,
    '\tschema: z.object({',
    ...fields,
    '\t}),',
    '});',
  ].join('\n');
  return withIndentUnit(text, style.unit);
}

function stringText(value: string, quote: '"' | "'"): string {
  const json = JSON.stringify(value);
  return quote === '"' ? json : `'${json.slice(1, -1).replaceAll('\\"', '"').replaceAll("'", "\\'")}'`;
}

function quoteStyle(file: ts.SourceFile): '"' | "'" {
  const first = file.statements.find(ts.isImportDeclaration);
  return first !== undefined && file.text.charAt(first.moduleSpecifier.getStart(file)) === '"' ? '"' : "'";
}

// --- imports -----------------------------------------------------------------------------------

// The import edits that bind defineCollection, z and feedLoader, reusing what the config already imports from a
// module that provides them. A name bound to anything else is a refusal: Stacki's code would mean another thing.
function importEdits(file: ts.SourceFile, loaderModule: string): Result<readonly SpanEdit[], ConfigRefusal> {
  const wanted: readonly { readonly name: string; readonly modules: readonly string[] }[] = [
    { name: 'defineCollection', modules: MODULES.defineCollection },
    { name: 'z', modules: MODULES.z },
    { name: LOADER_NAME, modules: [loaderModule] },
  ];
  const missing = new Map<string, string[]>();
  for (const { name, modules } of wanted) {
    const from = importedFrom(file, name);
    if (from !== undefined) {
      const reused = modules.includes(from) || (name === LOADER_NAME && isLoaderModule(from));
      if (!reused) {
        return err('config-code');
      }
      continue;
    }
    if (boundAtTop(file, name)) {
      return err('config-code');
    }
    const module = modules[0];
    assert(module !== undefined, 'Every binding has a module to come from');
    missing.set(module, [...(missing.get(module) ?? []), name]);
  }
  const edits: SpanEdit[] = [];
  const quote = quoteStyle(file);
  const lines: string[] = [];
  for (const [module, names] of missing) {
    const existing = file.statements.filter(ts.isImportDeclaration).find((statement) => moduleOf(statement) === module);
    const bindings = existing?.importClause?.namedBindings;
    if (existing !== undefined && bindings !== undefined && ts.isNamedImports(bindings) && existing.importClause?.isTypeOnly !== true) {
      const last = bindings.elements.at(-1);
      const at = last === undefined ? bindings.getStart(file) + 1 : last.getEnd();
      edits.push({ start: at, end: at, text: `${last === undefined ? ' ' : ', '}${names.join(', ')}${last === undefined ? ' ' : ''}` });
    } else {
      lines.push(`import { ${names.join(', ')} } from ${stringText(module, quote)};`);
    }
  }
  if (lines.length > 0) {
    const last = [...file.statements].reverse().find(ts.isImportDeclaration);
    const at = last === undefined ? 0 : last.getEnd();
    edits.push(
      last === undefined ? { start: 0, end: 0, text: `${lines.join('\n')}\n\n` } : { start: at, end: at, text: lines.map((line) => `\n${line}`).join('') },
    );
  }
  return ok(edits);
}

// The loader's import path from the config's folder: `./loaders/stacki-feed` from src/content.config.ts.
function loaderSpecifier(configFile: string): string {
  const relative = path.posix.relative(path.posix.dirname(configFile), SOURCE_LOADER_FILES['rss-feed'].replace(/\.ts$/, ''));
  return relative.startsWith('.') ? relative : `./${relative}`;
}

function isLoaderModule(module: string | undefined): boolean {
  return module !== undefined && /(^|\/)loaders\/stacki-feed(\.[cm]?[jt]s)?$/.test(module);
}

function moduleOf(statement: ts.ImportDeclaration): string | undefined {
  return ts.isStringLiteral(statement.moduleSpecifier) ? statement.moduleSpecifier.text : undefined;
}

function importedFrom(file: ts.SourceFile, name: string): string | undefined {
  for (const statement of file.statements) {
    if (ts.isImportDeclaration(statement) && importedNames(statement).includes(name)) {
      return moduleOf(statement);
    }
  }
  return undefined;
}

function importedNames(statement: ts.ImportDeclaration): readonly string[] {
  const clause = statement.importClause;
  const names: string[] = clause?.name === undefined ? [] : [clause.name.text];
  const bindings = clause?.namedBindings;
  if (bindings !== undefined && ts.isNamedImports(bindings)) {
    names.push(...bindings.elements.map((element) => element.name.text));
  } else if (bindings !== undefined) {
    names.push(bindings.name.text);
  }
  return names;
}

function boundAtTop(file: ts.SourceFile, name: string): boolean {
  for (const statement of file.statements) {
    if (ts.isImportDeclaration(statement) && importedNames(statement).includes(name)) {
      return true;
    }
    if (ts.isVariableStatement(statement) && statement.declarationList.declarations.some((each) => ts.isIdentifier(each.name) && each.name.text === name)) {
      return true;
    }
    if ((ts.isFunctionDeclaration(statement) || ts.isClassDeclaration(statement)) && statement.name?.text === name) {
      return true;
    }
  }
  return false;
}

function statementOf(node: ts.Node): ts.Statement | undefined {
  let current: ts.Node = node;
  for (let depth = 0; depth < 16; depth += 1) {
    if (ts.isVariableStatement(current)) {
      return current;
    }
    current = current.parent;
  }
  return undefined;
}

// How often an identifier appears, imports included; property names and member names are not uses.
function identifierUses(file: ts.SourceFile, name: string): number {
  let uses = 0;
  const pending: ts.Node[] = [file];
  for (let visited = 0; pending.length > 0 && visited < 200_000; visited += 1) {
    const node = pending.pop();
    if (node === undefined) {
      continue;
    }
    if (ts.isIdentifier(node) && node.text === name) {
      const parent = node.parent;
      const key = (ts.isPropertyAssignment(parent) && parent.name === node) || (ts.isPropertyAccessExpression(parent) && parent.name === node);
      uses += key ? 0 : 1;
    }
    node.forEachChild((child) => {
      pending.push(child);
    });
  }
  return uses;
}

// --- the loader call ---------------------------------------------------------------------------

// The feedLoader({ ... }) options of a collection, when it is declared with one.
function loaderOptions(source: string, collection: string): { readonly object: ts.ObjectLiteralExpression; readonly file: ts.SourceFile } | undefined {
  const located = locate(source, collection);
  if (!located.ok) {
    return undefined;
  }
  const { call, file } = located.value;
  const options = call?.arguments[0];
  if (options === undefined || !ts.isObjectLiteralExpression(options)) {
    return undefined;
  }
  const loader = options.properties.find((property) => propertyName(property) === 'loader');
  if (loader === undefined || !ts.isPropertyAssignment(loader) || !ts.isCallExpression(loader.initializer)) {
    return undefined;
  }
  const callee = loader.initializer.expression;
  const first = loader.initializer.arguments[0];
  if (!ts.isIdentifier(callee) || callee.text !== LOADER_NAME || first === undefined || !ts.isObjectLiteralExpression(first)) {
    return undefined;
  }
  return { object: first, file };
}
