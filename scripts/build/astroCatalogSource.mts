// Derives the Config screen's catalog of astro.config options from an installed Astro: its config schema (Zod,
// turned into JSON Schema by Zod's own `toJSONSchema`, input side) gives every option's path, type and default;
// its documentation comments (`@name` and `@version` in dist/types/public/config.d.ts) give the version that
// added each one. Pure: astroCatalog.mts reads the files and writes the module; the catalog test runs the same
// derivation against the installed Astro and fails when the checked-in module differs.
//
// The walk follows objects written with named properties down to their leaves. A few options are taken whole,
// because their value is code a person writes (an adapter call, integration calls, plugin lists) or belongs to
// another screen (redirects, fonts, the environment schema): those are leaves of kind `code`.
import type { ConfigLiteral, OptionType, RecordField, SchemaOption } from '../../shared/properties/configOptions/optionTypes.ts';

/** Paths taken whole: their values are calls, functions or other screens' business. */
export const WHOLE_PATHS: readonly string[] = [
  'adapter',
  'integrations',
  'redirects',
  'fonts',
  'env.schema',
  'session',
  'cache',
  'routeRules',
  'logger',
  'image.service',
  'image.endpoint',
  'markdown.processor',
  'markdown.syntaxHighlight',
  'markdown.shikiConfig.transformers',
  'experimental.svgOptimizer',
  'vite',
];

// How deep the walk goes, and how many options it may find (the Config screen's own bound is 256 options).
const LIMITS = { depthMax: 6, optionsMax: 256 } as const;

type Node = Readonly<Record<string, unknown>>;

function asNode(value: unknown): Node | undefined {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return undefined;
  }
  return Object.fromEntries(Object.entries(value));
}

function members(node: Node): readonly Node[] {
  const any = node['anyOf'];
  if (!Array.isArray(any)) {
    return [];
  }
  return any.flatMap((item: unknown) => {
    const member = asNode(item);
    return member === undefined ? [] : [member];
  });
}

function properties(node: Node): Readonly<Record<string, Node>> | undefined {
  const value = asNode(node['properties']);
  if (value === undefined || Object.keys(value).length === 0) {
    return undefined;
  }
  return Object.fromEntries(
    Object.entries(value).flatMap(([key, child]) => {
      const inner = asNode(child);
      return inner === undefined ? [] : [[key, inner]];
    }),
  );
}

// The literal choices a node stands for (`'always'`, an enum, `true`), or undefined when it takes free values.
function choicesOf(node: Node): readonly (string | boolean)[] | undefined {
  const constant = node['const'];
  if (typeof constant === 'string' || typeof constant === 'boolean') {
    return [constant];
  }
  const values = node['enum'];
  if (Array.isArray(values) && values.every((value: unknown) => typeof value === 'string')) {
    return values.flatMap((value: unknown) => (typeof value === 'string' ? [value] : []));
  }
  if (node['type'] === 'boolean') {
    return [true, false];
  }
  return undefined;
}

/** The schema's type in a few words, for an option the screen shows as code. */
export function shapeOf(node: Node, depth = 0): string {
  if (depth > LIMITS.depthMax) {
    return 'unknown';
  }
  const list = members(node);
  if (list.length > 0) {
    return [...new Set(list.map((member) => shapeOf(member, depth + 1)))].join(' | ');
  }
  const constant = node['const'];
  if (typeof constant === 'string') {
    return `'${constant}'`;
  }
  if (typeof constant === 'boolean') {
    return String(constant);
  }
  const type = node['type'];
  if (Array.isArray(type)) {
    return type.filter((each: unknown) => each !== 'null').join(' | ');
  }
  if (type === 'array') {
    const items = asNode(node['items']);
    return `${items === undefined ? 'unknown' : shapeOf(items, depth + 1)}[]`;
  }
  if (type === 'integer') {
    return 'number';
  }
  if (typeof type === 'string') {
    return type;
  }
  return 'unknown';
}

function isTextList(node: Node): boolean {
  const items = asNode(node['items']);
  return node['type'] === 'array' && items !== undefined && items['type'] === 'string' && items['enum'] === undefined;
}

function isTextMap(node: Node): boolean {
  const values = asNode(node['additionalProperties']);
  return node['type'] === 'object' && properties(node) === undefined && values !== undefined && values['type'] === 'string';
}

function numberType(node: Node): OptionType {
  const minimum = node['minimum'];
  const maximum = node['maximum'];
  return {
    kind: 'number',
    ...(typeof minimum === 'number' ? { min: minimum } : {}),
    ...(typeof maximum === 'number' && maximum < Number.MAX_SAFE_INTEGER ? { max: maximum } : {}),
    ...(node['type'] === 'integer' ? { integer: true } : {}),
  };
}

// `['string', 'null']` is a string Astro also takes as null (left out, the default applies): a string here.
function singleType(node: Node): unknown {
  const type = node['type'];
  if (!Array.isArray(type)) {
    return type;
  }
  const kinds = type.filter((each: unknown) => each !== 'null');
  return kinds.length === 1 ? kinds[0] : undefined;
}

/** How the screen edits a schema node: a control's kind, or `code`. */
export function typeOf(node: Node): OptionType {
  const list = members(node);
  if (list.length > 0) {
    const choices = list.map(choicesOf);
    if (choices.every((each) => each !== undefined)) {
      return { kind: 'choice', choices: [...new Set(choices.flat())] };
    }
    return { kind: 'code', shape: shapeOf(node) };
  }
  const type = singleType(node);
  if (type === 'boolean') {
    const constant = node['const'];
    return typeof constant === 'boolean' ? { kind: 'choice', choices: [constant] } : { kind: 'boolean' };
  }
  if (type === 'string') {
    const choices = choicesOf(node);
    return choices === undefined ? { kind: 'text' } : { kind: 'choice', choices };
  }
  if (type === 'number' || type === 'integer') {
    return numberType(node);
  }
  if (isTextList(node)) {
    return { kind: 'list' };
  }
  if (isTextMap(node)) {
    return { kind: 'map' };
  }
  return { kind: 'code', shape: shapeOf(node) };
}

function literalOf(value: unknown, depth = 0): ConfigLiteral | undefined {
  if (depth > LIMITS.depthMax) {
    return undefined;
  }
  if (typeof value === 'string' || typeof value === 'boolean') {
    return value;
  }
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : undefined;
  }
  if (Array.isArray(value)) {
    const items = value.map((item: unknown) => literalOf(item, depth + 1));
    return items.every((item) => item !== undefined) ? items : undefined;
  }
  const record = asNode(value);
  if (record === undefined) {
    return undefined;
  }
  const entries = Object.entries(record).map(([key, item]): [string, ConfigLiteral | undefined] => [key, literalOf(item, depth + 1)]);
  return entries.every((entry): entry is [string, ConfigLiteral] => entry[1] !== undefined) ? Object.fromEntries(entries) : undefined;
}

/** `5.x` → `5.0.0`, `7.2` → `7.2.0`; undefined for anything else. */
export function normalVersion(text: string): string | undefined {
  const match = /^(\d+)(?:\.(\d+|x))?(?:\.(\d+|x))?$/.exec(text.trim());
  if (match === null) {
    return undefined;
  }
  const part = (value: string | undefined): string => (value === undefined || value === 'x' ? '0' : value);
  return `${match[1] ?? '0'}.${part(match[2])}.${part(match[3])}`;
}

/** `@name` → `@version` from Astro's documentation comments. */
export function versionsOf(docs: string): ReadonlyMap<string, string> {
  const versions = new Map<string, string>();
  let name: string | undefined;
  for (const line of docs.split('\n')) {
    const named = /@name\s+(\S+)/.exec(line);
    if (named !== null) {
      name = named[1];
      continue;
    }
    const version = /@version\s+(\S+)/.exec(line);
    if (version !== null && name !== undefined) {
      const normal = normalVersion(version[1] ?? '');
      if (normal !== undefined && !versions.has(name)) {
        versions.set(name, normal);
      }
      name = undefined;
    }
  }
  return versions;
}

function optionAt(path: string, node: Node, versions: ReadonlyMap<string, string>): SchemaOption {
  const type = WHOLE_PATHS.includes(path) ? { kind: 'code' as const, shape: shapeOf(node) } : typeOf(node);
  const fallback = type.kind === 'code' ? undefined : literalOf(node['default']);
  const since = versions.get(path);
  return { path, type, ...(fallback === undefined ? {} : { fallback }), ...(since === undefined ? {} : { since }) };
}

/** Every option of the schema, in the schema's order. */
export function deriveAstroOptions(schema: unknown, docs: string): readonly SchemaOption[] {
  const root = asNode(schema);
  const top = root === undefined ? undefined : properties(root);
  if (top === undefined) {
    throw new Error('The Astro schema has no options');
  }
  const versions = versionsOf(docs);
  const found: SchemaOption[] = [];
  const pending: { readonly path: string; readonly node: Node }[] = Object.entries(top).map(([key, node]) => ({ path: key, node }));
  // Depth-first in the schema's own order: each object's children replace it where it stood.
  for (let step = 0; pending.length > 0; step += 1) {
    if (step > LIMITS.optionsMax * 4 || found.length > LIMITS.optionsMax) {
      throw new Error('The Astro schema has more options than the catalog bound');
    }
    const next = pending.shift();
    if (next === undefined) {
      break;
    }
    const children = WHOLE_PATHS.includes(next.path) || next.path.split('.').length >= LIMITS.depthMax ? undefined : properties(next.node);
    if (children === undefined || members(next.node).length > 0) {
      found.push(optionAt(next.path, next.node, versions));
    } else {
      pending.unshift(...Object.entries(children).map(([key, node]) => ({ path: `${next.path}.${key}`, node })));
    }
  }
  return found;
}

/** The schema node at `path`, following named properties and the object members of a union. */
export function schemaNodeAt(schema: unknown, path: string): Node | undefined {
  let node = asNode(schema);
  for (const key of path.split('.')) {
    if (node === undefined) {
      return undefined;
    }
    const direct = properties(node)?.[key];
    const viaUnion = members(node)
      .map((member) => properties(member)?.[key])
      .find((child) => child !== undefined);
    node = direct ?? viaUnion;
  }
  return node;
}

// A list whose items may be any text: `string[]`, or a list of text or objects (`i18n.locales`).
function itemsTakeText(node: Node): boolean {
  const items = asNode(node['items']);
  if (singleType(node) !== 'array' || items === undefined) {
    return false;
  }
  const kinds = members(items).length > 0 ? members(items) : [items];
  return kinds.some((kind) => singleType(kind) === 'string' && kind['const'] === undefined && kind['enum'] === undefined);
}

// Whether the node is a list of numbers (`image.breakpoints`).
function itemsTakeNumbers(node: Node): boolean {
  const items = asNode(node['items']);
  if (singleType(node) !== 'array' || items === undefined) {
    return false;
  }
  const kinds = members(items).length > 0 ? members(items) : [items];
  return kinds.some((kind) => singleType(kind) === 'number' || singleType(kind) === 'integer');
}

// Whether the node is a list of objects that take each of `fields` as text (`image.remotePatterns`).
function itemsTakeRecords(node: Node, fields: readonly RecordField[]): boolean {
  const items = asNode(node['items']);
  if (singleType(node) !== 'array' || items === undefined) {
    return false;
  }
  const kinds = members(items).length > 0 ? members(items) : [items];
  return kinds.some((kind) => {
    const known = properties(kind);
    if (singleType(kind) !== 'object' || known === undefined) {
      return false;
    }
    return fields.every((field) => {
      const property = asNode(known[field.key]);
      return property !== undefined && typesOf(property).includes('string');
    });
  });
}

// Every type a node names: `'string'`, or each of `['string', 'boolean']`.
function typesOf(node: Node): readonly unknown[] {
  const type = node['type'];
  return Array.isArray(type) ? type : [type];
}

function memberAccepts(node: Node, type: OptionType): boolean {
  switch (type.kind) {
    case 'boolean':
      return typesOf(node).includes('boolean') && node['const'] === undefined;
    case 'choice':
      return false;
    case 'text':
      return typesOf(node).includes('string') && node['const'] === undefined && node['enum'] === undefined;
    case 'number':
      return typesOf(node).includes('number') || typesOf(node).includes('integer');
    case 'list':
      return itemsTakeText(node);
    case 'numberList':
      return itemsTakeNumbers(node);
    case 'textOrList':
      return false;
    case 'map':
      return isTextMap(node);
    case 'records':
      return itemsTakeRecords(node, type.fields);
    case 'code':
      return true;
    default: {
      const exhaustive: never = type;
      return exhaustive;
    }
  }
}

/**
 * Whether every value of `type` is one the schema node takes: a curated option may offer less than Astro accepts
 * (`security.csp` as on or off), never more.
 */
export function schemaAccepts(node: Node, type: OptionType, depth = 0): boolean {
  if (depth > LIMITS.depthMax) {
    return false;
  }
  const all = members(node).length > 0 ? members(node) : [node];
  if (type.kind === 'choice') {
    return type.choices.every((choice) =>
      all.some((member) => (choicesOf(member) ?? []).includes(choice) || (typeof choice === 'string' && memberAccepts(member, { kind: 'text' }))),
    );
  }
  if (type.kind === 'textOrList') {
    return schemaAccepts(node, { kind: 'text' }, depth + 1) && schemaAccepts(node, { kind: 'list' }, depth + 1);
  }
  return all.some((member) => memberAccepts(member, type));
}

// The generated folder is outside Prettier and ESLint (`**/generated/`), so JSON is the module's own notation:
// it writes every string, quote and escape exactly.
function literalCode(value: ConfigLiteral): string {
  return JSON.stringify(value);
}

function typeCode(type: OptionType): string {
  return JSON.stringify(type);
}

/** The generated module's text. */
export function astroCatalogModule(version: string, options: readonly SchemaOption[]): string {
  const rows = options.map((option) => {
    const parts = [`path: '${option.path}'`, `type: ${typeCode(option.type)}`];
    if (option.fallback !== undefined) {
      parts.push(`fallback: ${literalCode(option.fallback)}`);
    }
    if (option.since !== undefined) {
      parts.push(`since: '${option.since}'`);
    }
    return `  { ${parts.join(', ')} },`;
  });
  return [
    '// Generated by scripts/build/astroCatalog.mts from the Astro installed in studio/node_modules; do not edit.',
    "// Every astro.config option Astro's own schema names, with its type, default and the version that added it.",
    '// test/shared/properties/configOptions/astroCatalog.test.ts fails when this differs from what the installed Astro says.',
    "import type { SchemaOption } from '../configOptions/optionTypes';",
    '',
    `export const ASTRO_CATALOG_VERSION = '${version}';`,
    '',
    'export const ASTRO_OPTIONS: readonly SchemaOption[] = [',
    ...rows,
    '];',
    '',
  ].join('\n');
}
