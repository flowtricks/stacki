// The content config's text for REST API sources: a collection declared with Stacki's restLoader(), its options
// (address, list path, address field, the key by its `.env` name, the snapshot, the fields) and its schema; the same
// collection set up again (Edit connection); and the collection taken out. Built on the content config engine like
// the CSV source (csvConfigPatch.ts): parsed as TypeScript, never run, edited by spans, the rest byte for byte. A
// config the engine cannot follow is refused as `config-code`, never guessed at.
//
// The options carry only names: a key's value never appears in this file (facts §2).
import path from 'node:path';
import ts from 'typescript';

import { assert } from '../../../../shared/core/assert';
import { CODE_INDENT_UNIT, indentUnitOf, withIndentUnit } from '../../../../shared/core/indent';
import { err, ok, type Result } from '../../../../shared/core/result';
import { isRestFieldType } from '../../../../shared/properties/cmsSources/rest/restDetect';
import { restFieldSchema } from '../../../../shared/properties/cmsSources/rest/restFieldSchema';
import { keyDescriptor } from '../../../../shared/properties/cmsSources/rest/restKey';
import { REST_SOURCE_LIMITS } from '../../../../shared/properties/cmsSources/rest/restLimits';
import { isReadableKey } from '../../../../shared/properties/cmsSources/rest/restPick';
import { snapshotPathOf } from '../../../../shared/properties/cmsSources/rest/restSnapshot';
import type { RestFieldSpec, RestSourceSpec } from '../../../../shared/properties/cmsSources/rest/restSourceContract';
import { SOURCE_LOADER_FILES } from '../../../../shared/properties/cmsSources/sourceKinds';
import { editCollectionSchema } from '../../astroSchemaEdit';
import { applyEdits, collectionsObject, keyText, locate, propertyList, propertyName, unwrap, type SpanEdit } from '../../astroSchemaSyntax';
import { syntaxErrorsIn } from '../csvConfigPatch';

export type RestConfigRefusal = 'config-code' | 'name-taken';

const LOADER_FUNCTION = 'restLoader';
// The modules a binding may already come from, written by a person or a template.
const MODULES = { defineCollection: ['astro:content'], z: ['astro/zod', 'astro:content', 'zod'] } as const;

/** A new content config holding one REST collection (a project without one). */
export function newRestConfigText(spec: RestSourceSpec): string {
  return [
    "import { defineCollection } from 'astro:content';",
    "import { z } from 'astro/zod';",
    `import { ${LOADER_FUNCTION} } from './${loaderModulePath()}';`,
    '',
    declarationText(spec, spec.collection, { unit: CODE_INDENT_UNIT, quote: "'" }),
    '',
    `export const collections = { ${spec.collection} };`,
    '',
  ].join('\n');
}

/** The config with the REST collection added beside the others, or why it cannot be. */
export function addRestCollection(source: string, spec: RestSourceSpec, configFile: string): Result<string, RestConfigRefusal> {
  if (syntaxErrorsIn(source, 'content.config.ts')) {
    return err('config-code');
  }
  const file = ts.createSourceFile('content.config.ts', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const collections = collectionsObject(file);
  const exported = collections === undefined ? undefined : statementOf(collections);
  if (collections === undefined || exported === undefined) {
    return err('config-code');
  }
  if (collections.properties.some((property) => propertyName(property) === spec.collection)) {
    return err('name-taken');
  }
  const imports = importEdits(file, configFile);
  if (!imports.ok) {
    return imports;
  }
  const constant = [spec.collection, `${spec.collection}Collection`].find((name) => !boundAtTop(file, name));
  if (constant === undefined) {
    return err('name-taken');
  }
  const style = { unit: indentUnitOf(source), quote: quoteStyle(file) };
  const entry = constant === spec.collection ? constant : `${spec.collection}: ${constant}`;
  const listed = collections.properties.map((property) => property.getText(file));
  const start = exported.getStart(file);
  const text = applyEdits(source, [
    ...imports.value,
    { start, end: start, text: `${declarationText(spec, constant, style)}\n\n` },
    propertyList(collections, file, [...listed, entry]),
  ]);
  assert(locate(text, spec.collection).ok, 'An added REST collection is listed in the config');
  assert(!syntaxErrorsIn(text, 'content.config.ts'), 'An added REST collection leaves the config valid');
  return ok(text);
}

/** The config without the collection, and without the loader's import when nothing else uses restLoader any more. */
export function removeRestCollection(source: string, collection: string): Result<{ readonly text: string; readonly loaderUnused: boolean }, RestConfigRefusal> {
  if (!locate(source, collection).ok) {
    return err('config-code');
  }
  const removed = editCollectionSchema(source, collection, { kind: 'deleteCollection' });
  if (!removed.ok) {
    return err('config-code');
  }
  const tidy = /\n\n\n/.test(source) ? removed.value.text : removed.value.text.replace(/\n{3,}/g, '\n\n');
  const file = ts.createSourceFile('content.config.ts', tidy, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  if (identifierUses(file, LOADER_FUNCTION) > 1) {
    return ok({ text: tidy, loaderUnused: false });
  }
  const loaderImport = file.statements.filter(ts.isImportDeclaration).find((statement) => isLoaderModule(moduleOf(statement)));
  if (loaderImport === undefined) {
    return ok({ text: tidy, loaderUnused: identifierUses(file, LOADER_FUNCTION) === 0 });
  }
  const names = importedNames(loaderImport);
  if (names.length > 1) {
    // The import names more than restLoader (a person's own helper from the file): only restLoader goes.
    const bindings = loaderImport.importClause?.namedBindings;
    assert(bindings !== undefined, 'A loader import with several names has bindings');
    assert(ts.isNamedImports(bindings), 'A loader import with several names names its bindings');
    const kept = bindings.elements.filter((element) => element.name.text !== LOADER_FUNCTION).map((element) => element.getText(file));
    return ok({ text: applyEdits(tidy, [{ start: bindings.getStart(file), end: bindings.getEnd(), text: `{ ${kept.join(', ')} }` }]), loaderUnused: false });
  }
  const end = tidy.charAt(loaderImport.getEnd()) === '\n' ? loaderImport.getEnd() + 1 : loaderImport.getEnd();
  return ok({ text: applyEdits(tidy, [{ start: loaderImport.getStart(file), end, text: '' }]), loaderUnused: true });
}

/** The collection set up again from `spec` (Edit connection): taken out and declared anew, as one change. */
export function replaceRestCollection(source: string, spec: RestSourceSpec, configFile: string): Result<string, RestConfigRefusal> {
  const removed = removeRestCollection(source, spec.collection);
  if (!removed.ok) {
    return removed;
  }
  return addRestCollection(removed.value.text, spec, configFile);
}

/** The fields a collection's restLoader() options list, read back from the config's text; undefined when unreadable. */
export function readRestFields(source: string, collection: string): readonly RestFieldSpec[] | undefined {
  const located = locate(source, collection);
  if (!located.ok) {
    return undefined;
  }
  const options = loaderOptions(located.value.call);
  const property = options?.properties.find((each) => propertyName(each) === 'fields');
  const list = property !== undefined && ts.isPropertyAssignment(property) ? unwrap(property.initializer) : undefined;
  if (list === undefined || !ts.isArrayLiteralExpression(list) || list.elements.length > REST_SOURCE_LIMITS.fieldsMax) {
    return undefined;
  }
  const fields: RestFieldSpec[] = [];
  for (const element of list.elements) {
    const field = fieldOf(element);
    if (field === undefined) {
      return undefined;
    }
    fields.push(field);
  }
  return fields;
}

// --- the declaration ---------------------------------------------------------------------------

function declarationText(spec: RestSourceSpec, constant: string, style: { readonly unit: string; readonly quote: '"' | "'" }): string {
  const quoted = (value: string) => stringText(value, style.quote);
  const key = keyDescriptor(spec.key);
  const options = [`url: ${quoted(spec.url)},`, `itemsPath: ${quoted(spec.itemsPath)},`, `idField: ${quoted(spec.idField)},`];
  if (key.headers.length > 0) {
    const headers = key.headers.map((header) => `{ name: ${quoted(header.name)}, env: ${quoted(header.env)}, scheme: ${quoted(header.scheme)} }`);
    options.push(`headers: [${headers.join(', ')}],`);
  }
  if (key.params.length > 0) {
    options.push(`params: [${key.params.map((param) => `{ name: ${quoted(param.name)}, env: ${quoted(param.env)} }`).join(', ')}],`);
  }
  if (spec.snapshot === 'save') {
    options.push(`snapshot: ${quoted(snapshotPathOf(spec.collection))},`);
  }
  const fieldLines = spec.fields.map(
    (field) => `\t\t\t{ key: ${quoted(field.key)}, path: [${field.path.map(quoted).join(', ')}], kind: ${quoted(field.kind)}, type: ${quoted(field.type)} },`,
  );
  const schema = spec.fields.map(
    (field) => `\t\t${keyText(field.key, { quoted: false })}: ${restFieldSchema(field.type, field.key === spec.idField ? 'address' : 'field')},`,
  );
  const text = [
    `const ${constant} = defineCollection({`,
    `\tloader: ${LOADER_FUNCTION}({`,
    ...options.map((line) => `\t\t${line}`),
    '\t\tfields: [',
    ...fieldLines,
    '\t\t],',
    '\t}),',
    '\tschema: z.object({',
    ...schema,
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

function loaderModulePath(): string {
  return path.posix.relative('src', SOURCE_LOADER_FILES['rest-api'].replace(/\.ts$/, ''));
}

// defineCollection, z and restLoader, reusing what the config already imports from a module that provides each. A
// name bound to anything else is a refusal: Stacki's code would mean another thing.
function importEdits(file: ts.SourceFile, configFile: string): Result<readonly SpanEdit[], RestConfigRefusal> {
  const relative = path.posix.relative(path.posix.dirname(configFile), SOURCE_LOADER_FILES['rest-api'].replace(/\.ts$/, ''));
  const loaderModule = relative.startsWith('.') ? relative : `./${relative}`;
  const wanted: readonly { readonly name: string; readonly modules: readonly string[] }[] = [
    { name: 'defineCollection', modules: MODULES.defineCollection },
    { name: 'z', modules: MODULES.z },
    { name: LOADER_FUNCTION, modules: [loaderModule] },
  ];
  const missing = new Map<string, string[]>();
  for (const { name, modules } of wanted) {
    const from = importedFrom(file, name);
    if (from !== undefined) {
      if (!modules.includes(from) && !(name === LOADER_FUNCTION && isLoaderModule(from))) {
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
  const quote = quoteStyle(file);
  const edits: SpanEdit[] = [];
  const lines: string[] = [];
  for (const [module, names] of missing) {
    const existing = file.statements
      .filter(ts.isImportDeclaration)
      .find((statement) => moduleOf(statement) === module || (module === loaderModule && isLoaderModule(moduleOf(statement))));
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

function isLoaderModule(module: string | undefined): boolean {
  return module !== undefined && /(^|\/)loaders\/rest-json(\.[cm]?[jt]s)?$/.test(module);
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

// --- reading the options back --------------------------------------------------------------------

function loaderOptions(call: ts.CallExpression | undefined): ts.ObjectLiteralExpression | undefined {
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
  if (!ts.isIdentifier(callee) || callee.text !== LOADER_FUNCTION || first === undefined || !ts.isObjectLiteralExpression(first)) {
    return undefined;
  }
  return first;
}

// One `{ key, path, kind, type }` literal, or undefined when it is written any other way.
function fieldOf(node: ts.Expression): RestFieldSpec | undefined {
  if (!ts.isObjectLiteralExpression(node)) {
    return undefined;
  }
  const text = (name: string): string | undefined => {
    const property = node.properties.find((each) => propertyName(each) === name);
    return property !== undefined && ts.isPropertyAssignment(property) && ts.isStringLiteralLike(property.initializer) ? property.initializer.text : undefined;
  };
  const pathProperty = node.properties.find((each) => propertyName(each) === 'path');
  const pathList = pathProperty !== undefined && ts.isPropertyAssignment(pathProperty) ? pathProperty.initializer : undefined;
  if (pathList === undefined || !ts.isArrayLiteralExpression(pathList) || pathList.elements.length > REST_SOURCE_LIMITS.fieldPathSegmentsMax) {
    return undefined;
  }
  const segments = pathList.elements.map((element) => (ts.isStringLiteralLike(element) && isReadableKey(element.text) ? element.text : undefined));
  const key = text('key');
  const kind = text('kind');
  const type = text('type');
  const path = segments.filter((segment): segment is string => segment !== undefined);
  if (key === undefined || path.length !== segments.length || path.length === 0 || !isRestFieldType(type)) {
    return undefined;
  }
  if (kind !== 'value' && kind !== 'list' && kind !== 'json') {
    return undefined;
  }
  return { key, path, kind, type };
}
