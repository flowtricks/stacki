// The content config's text for CSV sources: a new collection declared with Stacki's tableFile() loader, the schema's
// fields as columns come and go, and a collection taken out again. Built on the content config engine
// (astroSchemaSyntax.ts, astroSchemaEdit.ts): the config is read as TypeScript and never run, every edit is a span the
// parser found, and the rest of the file comes back byte for byte. A config written in a way that engine cannot
// follow (no plain `collections` object, a name Stacki needs already bound to something else, a syntax error) is
// refused as `config-code`, never guessed at: the panel then shows it as "Set in code" with the file to open.
import path from 'node:path';
import ts from 'typescript';

import { assert } from '../../../shared/core/assert';
import { CODE_INDENT_UNIT, indentUnitOf, withIndentUnit } from '../../../shared/core/indent';
import { err, ok, type Result } from '../../../shared/core/result';
import { CSV_FIELD_SCHEMA, type CsvFieldType, type CsvSchemaHelper } from '../../../shared/properties/cmsSources/csvFields';
import type { TableDelimiter } from '../../../shared/properties/cmsSources/sourceConfig';
import { SOURCE_LOADER_FILES } from '../../../shared/properties/cmsSources/sourceKinds';
import type { CsvHeaderMode } from '../../../shared/properties/dataSources/csv/csvTypes';
import { editCollectionSchema } from '../astroSchemaEdit';
import { applyEdits, collectionsObject, defineCall, keyText, locate, propertyList, propertyName, schemaObject, type SpanEdit } from '../astroSchemaSyntax';

/** What a CSV collection's declaration states. */
export interface CsvDeclaration {
  readonly collection: string;
  readonly file: string;
  readonly delimiter: TableDelimiter;
  readonly header: CsvHeaderMode;
  readonly idColumn: string;
  readonly fields: readonly CsvSchemaField[];
}

export interface CsvSchemaField {
  readonly key: string;
  readonly type: CsvFieldType;
  readonly optional: boolean;
}

/** Why the config cannot take the change: written in code Stacki will not change, or the name is in use. */
export type ConfigRefusal = 'config-code' | 'name-taken' | 'not-a-source';

/**
 * The generated loader a declaration calls: Stacki's tableFile() over a CSV file, or another generated kind's loader
 * (the sheet link's sheetLoader()). The schema helpers (csvNumber, csvBoolean, csvImage) always come from the CSV
 * loader file, which every kind with spreadsheet columns writes (sourceKinds.ts recipes).
 */
export interface LoaderCall {
  readonly name: string;
  /** The loader file the name is imported from (SOURCE_LOADER_FILES). */
  readonly loaderFile: string;
  /** The call's arguments as code, in the config's quote style. */
  readonly argumentsText: (quote: '"' | "'") => string;
}

/** A collection declared with any generated loader's call, its schema's fields typed as spreadsheet columns. */
export interface LoaderDeclaration {
  readonly collection: string;
  readonly call: LoaderCall;
  readonly fields: readonly CsvSchemaField[];
}

const CSV_LOADER_FILE = SOURCE_LOADER_FILES['csv-file'];
// Every loader file Stacki writes; an import from one of them is Stacki's to tidy when a collection goes.
const GENERATED_LOADER_FILES: readonly string[] = Object.values(SOURCE_LOADER_FILES);
// The modules a binding Stacki needs may already come from, written by a person or an older template.
const MODULES = {
  defineCollection: ['astro:content'],
  z: ['astro/zod', 'astro:content', 'zod'],
} as const;

/** A whole new content config holding one CSV collection (a project without one). */
export function newConfigText(declaration: CsvDeclaration): string {
  return newLoaderConfigText(csvLoaderDeclaration(declaration));
}

/** A whole new content config holding one collection read by a generated loader. */
export function newLoaderConfigText(declaration: LoaderDeclaration): string {
  const helpers = helpersOf(declaration.fields);
  const configFile = 'src/content.config.ts';
  const call = loaderSpecifier(configFile, declaration.call.loaderFile);
  const helperModule = loaderSpecifier(configFile, CSV_LOADER_FILE);
  const imports =
    call === helperModule
      ? [`import { ${[declaration.call.name, ...helpers].join(', ')} } from '${call}';`]
      : [`import { ${declaration.call.name} } from '${call}';`, ...(helpers.length === 0 ? [] : [`import { ${helpers.join(', ')} } from '${helperModule}';`])];
  const lines = [
    "import { defineCollection } from 'astro:content';",
    "import { z } from 'astro/zod';",
    ...imports,
    '',
    declarationText(declaration, declaration.collection, { unit: CODE_INDENT_UNIT, quote: "'" }),
    '',
    `export const collections = { ${declaration.collection} };`,
    '',
  ];
  return lines.join('\n');
}

/** The config with the CSV collection added beside the others, or why it cannot be. */
export function addCsvCollection(source: string, declaration: CsvDeclaration, configFile: string): Result<string, ConfigRefusal> {
  return addLoaderCollection(source, csvLoaderDeclaration(declaration), configFile);
}

/** The config with a collection read by a generated loader added beside the others, or why it cannot be. */
export function addLoaderCollection(source: string, declaration: LoaderDeclaration, configFile: string): Result<string, ConfigRefusal> {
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
  const imports = importEdits(file, configFile, declaration.call, helpersOf(declaration.fields));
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
  const edits: SpanEdit[] = [
    ...imports.value,
    { start, end: start, text: `${declarationText(declaration, constant, style)}\n\n` },
    propertyList(collections, file, [...listed, entry]),
  ];
  const text = applyEdits(source, edits);
  // The result must read back with the collection listed and declared by Stacki's loader.
  const back = locate(text, declaration.collection);
  assert(back.ok, 'An added collection is listed in the config it was added to');
  assert(!syntaxErrorsIn(text, 'content.config.ts'), 'An added collection leaves the config valid');
  return ok(text);
}

/**
 * The config without the collection, and without each generated loader's import names nothing else in it uses any
 * more. `loaderUnused` says the CSV loader is no longer used (the caller then removes its file too); `unusedLoaders`
 * lists every generated loader file the config no longer imports.
 */
export function removeCollection(
  source: string,
  collection: string,
): Result<{ readonly text: string; readonly loaderUnused: boolean; readonly unusedLoaders: readonly string[] }, ConfigRefusal> {
  const located = locate(source, collection);
  if (!located.ok) {
    return err('config-code');
  }
  const removed = editCollectionSchema(source, collection, { kind: 'deleteCollection' });
  if (!removed.ok) {
    return err('config-code');
  }
  // The blank line that set the declaration apart goes with it, unless the file kept such gaps of its own.
  let text = /\n\n\n/.test(source) ? removed.value.text : removed.value.text.replace(/\n{3,}/g, '\n\n');
  const unusedLoaders: string[] = [];
  for (const loaderFile of GENERATED_LOADER_FILES) {
    const tidied = withoutUnusedLoaderImport(text, loaderFile);
    text = tidied.text;
    if (tidied.unused) {
      unusedLoaders.push(loaderFile);
    }
  }
  const file = ts.createSourceFile('content.config.ts', text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const csvImported = file.statements.filter(ts.isImportDeclaration).some((statement) => isLoaderModule(moduleOf(statement), CSV_LOADER_FILE));
  const loaderUnused = unusedLoaders.includes(CSV_LOADER_FILE) || (!csvImported && !usesLoaderNames(file));
  assert(unusedLoaders.length <= GENERATED_LOADER_FILES.length, 'Each loader file is counted once');
  return ok({ text, loaderUnused, unusedLoaders });
}

// One generated loader's import with the names nothing else uses taken out, or gone when none is used. `unused`: the
// config imported the loader before and imports nothing from it now.
function withoutUnusedLoaderImport(text: string, loaderFile: string): { readonly text: string; readonly unused: boolean } {
  const file = ts.createSourceFile('content.config.ts', text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const loaderImport = file.statements.filter(ts.isImportDeclaration).find((statement) => isLoaderModule(moduleOf(statement), loaderFile));
  if (loaderImport === undefined) {
    return { text, unused: false };
  }
  const names = importedNames(loaderImport);
  const used = names.filter((name) => identifierUses(file, name) > 1);
  if (used.length > 0) {
    // Another collection still reads through the loader: only the names nothing uses go.
    const unused = names.filter((name) => !used.includes(name));
    return { text: unused.length === 0 ? text : withoutImportNames(file, loaderImport, unused), unused: false };
  }
  const end = file.text.charAt(loaderImport.getEnd()) === '\n' ? loaderImport.getEnd() + 1 : loaderImport.getEnd();
  return { text: applyEdits(file.text, [{ start: loaderImport.getStart(file), end, text: '' }]), unused: true };
}

/** A new schema field for a column, optional (a new column's cells start empty), with the helper import it needs. */
export function addSchemaField(source: string, configFile: string, collection: string, field: CsvSchemaField): Result<string, ConfigRefusal> {
  const located = locate(source, collection);
  if (!located.ok || located.value.object === undefined) {
    return err('config-code');
  }
  const { object, file } = located.value;
  if (object.properties.some((property) => propertyName(property) === field.key)) {
    return err('name-taken');
  }
  const imports = importEdits(file, configFile, undefined, helpersOf([field]));
  if (!imports.ok) {
    return imports;
  }
  const listed = object.properties.map((property) => property.getText(file));
  return ok(applyEdits(source, [...imports.value, propertyList(object, file, [...listed, fieldText(field)])]));
}

/** The schema field `from` renamed `to`, keeping its chain. */
export function renameSchemaField(source: string, collection: string, from: string, to: string): Result<string, ConfigRefusal> {
  if (from === to) {
    return ok(source);
  }
  const edited = editCollectionSchema(source, collection, { kind: 'renameField', from, to });
  return edited.ok ? ok(edited.value.text) : err('config-code');
}

/** The schema without field `key`; a field the schema never listed leaves the config as it is. */
export function removeSchemaField(source: string, collection: string, key: string): Result<string, ConfigRefusal> {
  const located = locate(source, collection);
  if (!located.ok || located.value.object === undefined) {
    return err('config-code');
  }
  if (!located.value.object.properties.some((property) => propertyName(property) === key)) {
    return ok(source);
  }
  const edited = editCollectionSchema(source, collection, { kind: 'removeField', name: key });
  return edited.ok ? ok(edited.value.text) : err('config-code');
}

/** The `idColumn` written in the collection's tableFile() options, renamed with its column. */
export function renameIdColumn(source: string, collection: string, from: string, to: string): Result<string, ConfigRefusal> {
  const located = locate(source, collection);
  if (!located.ok) {
    return err('config-code');
  }
  const { call, file } = located.value;
  const options = loaderOptions(call);
  const property = options?.properties.find((each) => propertyName(each) === 'idColumn');
  if (property === undefined || !ts.isPropertyAssignment(property) || !ts.isStringLiteralLike(property.initializer) || property.initializer.text !== from) {
    return err('config-code');
  }
  const literal = property.initializer;
  const quote = file.text.charAt(literal.getStart(file)) === '"' ? '"' : "'";
  return ok(applyEdits(source, [{ start: literal.getStart(file), end: literal.getEnd(), text: stringText(to, quote) }]));
}

/** Whether the collection is declared with tableFile() over `file`: the duplicate check reads the config, not a cache. */
export function tableFileOf(source: string, collection: string): string | undefined {
  const located = locate(source, collection);
  if (!located.ok) {
    return undefined;
  }
  const loader = loaderCall(located.value.call);
  const first = loader?.arguments[0];
  return first !== undefined && ts.isStringLiteralLike(first) ? first.text.replace(/^\.\//, '') : undefined;
}

// --- the declaration ---------------------------------------------------------------------------

// A CSV collection's declaration as a call of Stacki's tableFile(file, { delimiter, idColumn, header? }).
function csvLoaderDeclaration(declaration: CsvDeclaration): LoaderDeclaration {
  return {
    collection: declaration.collection,
    fields: declaration.fields,
    call: {
      name: 'tableFile',
      loaderFile: CSV_LOADER_FILE,
      argumentsText: (quote) => {
        const options = [`delimiter: ${stringText(declaration.delimiter, quote)}`, `idColumn: ${stringText(declaration.idColumn, quote)}`];
        if (declaration.header === 'none') {
          options.push(`header: ${stringText('none', quote)}`);
        }
        return `${stringText(declaration.file, quote)}, { ${options.join(', ')} }`;
      },
    },
  };
}

function declarationText(declaration: LoaderDeclaration, constant: string, style: { readonly unit: string; readonly quote: '"' | "'" }): string {
  const fields = declaration.fields.map((field) => `\t\t${fieldText(field)},`);
  const text = [
    `const ${constant} = defineCollection({`,
    `\tloader: ${declaration.call.name}(${declaration.call.argumentsText(style.quote)}),`,
    '\tschema: z.object({',
    ...fields,
    '\t}),',
    '});',
  ].join('\n');
  return withIndentUnit(text, style.unit);
}

function fieldText(field: CsvSchemaField): string {
  const schema = CSV_FIELD_SCHEMA[field.type].code;
  return `${keyText(field.key, { quoted: false })}: ${schema}${field.optional ? '.optional()' : ''}`;
}

function helpersOf(fields: readonly Pick<CsvSchemaField, 'type'>[]): readonly CsvSchemaHelper[] {
  const helpers = new Set<CsvSchemaHelper>();
  for (const field of fields) {
    const helper = CSV_FIELD_SCHEMA[field.type].helper;
    if (helper !== undefined) {
      helpers.add(helper);
    }
  }
  return [...helpers].sort();
}

/** A string literal in the config's quote style. */
export function stringText(value: string, quote: '"' | "'"): string {
  const json = JSON.stringify(value);
  return quote === '"' ? json : `'${json.slice(1, -1).replaceAll('\\"', '"').replaceAll("'", "\\'")}'`;
}

function quoteStyle(file: ts.SourceFile): '"' | "'" {
  const first = file.statements.find(ts.isImportDeclaration);
  return first !== undefined && file.text.charAt(first.moduleSpecifier.getStart(file)) === '"' ? '"' : "'";
}

// --- imports -----------------------------------------------------------------------------------

/**
 * The import edits that bind defineCollection, z, the loader call (tableFile when `call` is undefined) and the
 * helpers, reusing what the config already imports from a module that provides them. A name bound to anything else
 * is a refusal: Stacki's code would mean another thing.
 */
function importEdits(
  file: ts.SourceFile,
  configFile: string,
  call: Pick<LoaderCall, 'name' | 'loaderFile'> | undefined,
  helpers: readonly CsvSchemaHelper[],
): Result<readonly SpanEdit[], ConfigRefusal> {
  const loaderCall = call ?? { name: 'tableFile', loaderFile: CSV_LOADER_FILE };
  const wanted: readonly { readonly name: string; readonly modules: readonly string[]; readonly loaderFile?: string }[] = [
    { name: 'defineCollection', modules: MODULES.defineCollection },
    { name: 'z', modules: MODULES.z },
    { name: loaderCall.name, modules: [loaderSpecifier(configFile, loaderCall.loaderFile)], loaderFile: loaderCall.loaderFile },
    ...helpers.map((name) => ({ name, modules: [loaderSpecifier(configFile, CSV_LOADER_FILE)], loaderFile: CSV_LOADER_FILE })),
  ];
  const missing = new Map<string, { readonly names: string[]; readonly loaderFile: string | undefined }>();
  for (const { name, modules, loaderFile } of wanted) {
    const from = importedFrom(file, name);
    if (from !== undefined) {
      const reused = modules.some((module) => module === from) || (loaderFile !== undefined && isLoaderModule(from, loaderFile));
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
    missing.set(module, { names: [...(missing.get(module)?.names ?? []), name], loaderFile });
  }
  const edits: SpanEdit[] = [];
  const quote = quoteStyle(file);
  const lines: string[] = [];
  for (const [module, { names, loaderFile }] of missing) {
    const existing = file.statements
      .filter(ts.isImportDeclaration)
      .find((statement) => moduleOf(statement) === module || (loaderFile !== undefined && isLoaderModule(moduleOf(statement), loaderFile)));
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

// A loader's import path from the config's folder: `./loaders/table-file` from src/content.config.ts.
function loaderSpecifier(configFile: string, loaderFile: string): string {
  const relative = path.posix.relative(path.posix.dirname(configFile), loaderFile.replace(/\.ts$/, ''));
  return relative.startsWith('.') ? relative : `./${relative}`;
}

// Whether an import's module is the given generated loader file, however the path to it is written.
function isLoaderModule(module: string | undefined, loaderFile: string): boolean {
  const base = path.posix.basename(loaderFile).replace(/\.ts$/, '');
  return module !== undefined && new RegExp(`(^|/)loaders/${base}(\\.[cm]?[jt]s)?$`).test(module);
}

function moduleOf(statement: ts.ImportDeclaration): string | undefined {
  return ts.isStringLiteral(statement.moduleSpecifier) ? statement.moduleSpecifier.text : undefined;
}

// The module a name is imported from, by its local name.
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

function withoutImportNames(file: ts.SourceFile, statement: ts.ImportDeclaration, names: readonly string[]): string {
  const bindings = statement.importClause?.namedBindings;
  assert(bindings !== undefined, 'A loader import has bindings');
  assert(ts.isNamedImports(bindings), 'A loader import names its bindings');
  const kept = bindings.elements.filter((element) => !names.includes(element.name.text)).map((element) => element.getText(file));
  return applyEdits(file.text, [{ start: bindings.getStart(file), end: bindings.getEnd(), text: `{ ${kept.join(', ')} }` }]);
}

// Whether a top-level statement declares `name` (an import, a const, a function, a class).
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

function usesLoaderNames(file: ts.SourceFile): boolean {
  return ['tableFile', 'tableParser'].some((name) => identifierUses(file, name) > 0);
}

// How often an identifier appears in the file, imports included; property names and member names are not uses.
function identifierUses(file: ts.SourceFile, name: string): number {
  let uses = 0;
  const pending: ts.Node[] = [file];
  for (let visited = 0; pending.length > 0 && visited < 200_000; visited += 1) {
    const node = pending.pop();
    if (node === undefined) {
      continue;
    }
    if (ts.isIdentifier(node) && node.text === name && !isPropertyKey(node)) {
      uses += 1;
    }
    node.forEachChild((child) => {
      pending.push(child);
    });
  }
  return uses;
}

function isPropertyKey(node: ts.Identifier): boolean {
  const parent = node.parent;
  return (ts.isPropertyAssignment(parent) && parent.name === node) || (ts.isPropertyAccessExpression(parent) && parent.name === node);
}

// --- the loader call ---------------------------------------------------------------------------

function loaderCall(call: ts.CallExpression | undefined): ts.CallExpression | undefined {
  const options = call?.arguments[0];
  if (options === undefined || !ts.isObjectLiteralExpression(options)) {
    return undefined;
  }
  const loader = options.properties.find((property) => propertyName(property) === 'loader');
  if (loader === undefined || !ts.isPropertyAssignment(loader) || !ts.isCallExpression(loader.initializer)) {
    return undefined;
  }
  const callee = loader.initializer.expression;
  return ts.isIdentifier(callee) && callee.text === 'tableFile' ? loader.initializer : undefined;
}

function loaderOptions(call: ts.CallExpression | undefined): ts.ObjectLiteralExpression | undefined {
  const second = loaderCall(call)?.arguments[1];
  return second !== undefined && ts.isObjectLiteralExpression(second) ? second : undefined;
}

/** Whether a config's text has a syntax error; such a config is never patched. Parsed, never run. */
export function syntaxErrorsIn(text: string, fileName: string): boolean {
  const compiled = ts.transpileModule(text, {
    reportDiagnostics: true,
    compilerOptions: { target: ts.ScriptTarget.Latest, module: ts.ModuleKind.ESNext },
    fileName,
  });
  return (compiled.diagnostics ?? []).length > 0;
}

/** Whether a declared collection's schema is a plain object Stacki can add columns to. */
export function hasPlainSchema(source: string, collection: string): boolean {
  const located = locate(source, collection);
  return located.ok && schemaObject(defineCall(located.value.entry, located.value.file)) !== undefined;
}
