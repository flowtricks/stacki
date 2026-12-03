// What the names a spread can use hold, where the selected tag is written: the
// items of the loops around it, the file's declarations, its imports and its
// own props. Sources, most certain first: a literal written in the source or an
// imported module; then what the canvas last rendered, or the loop item on the
// copy shown, which are examples (spreadValue.ts, `varies`).

import { assert } from '../../../shared/core/assert';
import { escapeRegExp } from '../../../shared/core/regExpText';
import { toRecord } from '../../../shared/core/record';
import { parseLoopHead } from '../loopSource';
import { loopIndexesOfCopy } from '../loopSelection';
import { findImportOf, parseDestructures, type Destructure, type ImportLike } from '../dataSource';
import { parseFrontmatter, type ParsedFrontmatter } from '../loopSyntax';
import type { DataContext } from '../dataScope';
import type { ImportedValue } from '../importedValues';
import { evaluateCode, evaluateNode, type NameReader } from './spreadEvaluate';
import { SPREAD_LIMITS, UNKNOWN, fromData, fromSample, memberOf, objectValue, primitive, varying, type Member, type Value } from './spreadValue';

/** The parts of the binding picker's scope a spread is read against. */
export type SpreadScopeInput = Pick<
  DataContext,
  | 'frontmatter'
  | 'imports'
  | 'ancestorHeads'
  | 'propsSample'
  | 'propsInstance'
  | 'valueSamples'
  | 'importedValues'
  | 'itemIndex'
  | 'selectedCopy'
  | 'selectedItems'
> & {
  /** The open file is a component or a layout: whoever uses it decides its props. */
  readonly componentFile?: boolean | undefined;
};

const MEDIA_SPEC = /\.(png|jpe?g|gif|webp|avif|svg|ico|bmp|mp4|webm|mov|m4v|ogg|mp3|wav)(\?.*)?$/i;

export function spreadNames(input: SpreadScopeInput): NameReader {
  const frontmatter = input.frontmatter ?? '';
  const file: FileScope = {
    input,
    parsed: parseFrontmatter(frontmatter),
    destructures: parseDestructures(frontmatter),
    imports: input.imports ?? [],
    known: new Map(),
    reading: new Set(),
  };
  const outer: NameReader = (name) => fileName(file, name);
  return loopScope(file, outer);
}

// The file's names. `known` memoizes them; `reading` stops a name that reads itself.
interface FileScope {
  readonly input: SpreadScopeInput;
  readonly parsed: ParsedFrontmatter;
  readonly destructures: readonly Destructure[];
  readonly imports: readonly ImportLike[];
  readonly known: Map<string, Value>;
  readonly reading: Set<string>;
}

function fileName(file: FileScope, name: string): Value {
  const kept = file.known.get(name);
  if (kept !== undefined) {
    return kept;
  }
  if (file.reading.has(name) || file.reading.size >= SPREAD_LIMITS.depthMax) {
    return UNKNOWN;
  }
  file.reading.add(name);
  const value = readFileName(file, name);
  file.reading.delete(name);
  file.known.set(name, value);
  return value;
}

function readFileName(file: FileScope, name: string): Value {
  if (name === 'Astro') {
    return objectValue(new Map([['props', { presence: 'always', value: astroProps(file) }]]), { open: true });
  }
  const destructured = file.destructures.find((entry) => entry.name === name);
  const declaration = file.parsed.declarations.get(name);
  if (declaration !== undefined) {
    // Code that writes to a value after declaring it leaves the declaration telling only how it began.
    const written =
      declaration.init === undefined || changedAfterDeclaration(file.parsed.source, name)
        ? UNKNOWN
        : evaluateNode(declaration.init, file.parsed.source, (inner) => fileName(file, inner));
    return isWhole(written, 0) ? written : (sampled(file, name) ?? written);
  }
  if (destructured !== undefined) {
    return sampled(file, name) ?? destructuredValue(file, destructured);
  }
  const imported = importedName(file, name);
  return imported.kind === 'unknown' ? (sampled(file, name) ?? imported) : imported;
}

function sampled(file: FileScope, name: string): Value | undefined {
  const sample = file.input.valueSamples?.[name];
  return sample === undefined || sample === null ? undefined : fromSample(sample);
}

// Whether every part of a value is known, so no sample could say more.
function isWhole(value: Value, depth: number): boolean {
  if (depth > SPREAD_LIMITS.depthMax) {
    return false;
  }
  switch (value.kind) {
    case 'primitive':
    case 'asset':
      return true;
    case 'array':
      return value.complete && value.items.every((item) => isWhole(item, depth + 1));
    case 'object':
      return !value.open && [...value.members.values()].every((member) => member.presence === 'always' && isWhole(member.value, depth + 1));
    case 'unknown':
      return false;
    default: {
      const exhaustive: never = value;
      return exhaustive;
    }
  }
}

// `name.title = …`, `name[0] = …`, `name = …`, `name.push(…)`, `Object.assign(name, …)`, `delete name.title`.
// A wrong "changed" only turns a known value into an unknown one, so the test is generous.
function changedAfterDeclaration(source: string, name: string): boolean {
  const escaped = escapeRegExp(name);
  const member = '(?:\\??\\.[A-Za-z_$][\\w$]*|\\[[^\\]\\n]*\\])';
  const assigns = new RegExp(`(?<![\\w$.])${escaped}${member}+\\s*(?:[-+*/%&|^]|\\|\\||&&|\\?\\?)?=(?!=|>)`);
  const calls = new RegExp(`(?<![\\w$.])${escaped}(?:${member})*\\.(?:push|pop|shift|unshift|splice|sort|reverse|fill|set|delete)\\s*\\(`);
  const other = new RegExp(`(?:Object\\.assign\\(\\s*|delete\\s+)${escaped}(?![\\w$])`);
  const again = new RegExp(`(?:^|[;{}\\n])\\s*${escaped}\\s*(?:[-+*/%&|^]|\\|\\||&&|\\?\\?)?=(?!=|>)`);
  return assigns.test(source) || calls.test(source) || other.test(source) || again.test(source);
}

// `Astro.props` as far as it is known: the page's real props for the entry on
// the canvas, or what the instance this component was opened from passes.
function astroProps(file: FileScope): Value {
  const sample = toRecord(file.input.propsSample);
  const open = file.input.componentFile === true || file.input.propsInstance !== undefined;
  if (sample === undefined) {
    return open ? objectValue(new Map(), { open: true }) : UNKNOWN;
  }
  const members = new Map<string, Member>(Object.keys(sample).map((key) => [key, { presence: 'always', value: fromSample(sample[key]) }]));
  return objectValue(members, { open, varies: true });
}

// `const { title } = Astro.props`, `const { a, ...rest } = data`.
function destructuredValue(file: FileScope, entry: Destructure): Value {
  const from = entry.from.replace(/;$/, '').trim();
  const source = evaluateCode(from, (name) => fileName(file, name));
  if (entry.kind !== 'rest') {
    const value = memberOf(source, entry.prop);
    // A default the pattern writes applies when the value is missing; which it is may not be known.
    const missing = value.kind === 'primitive' && value.value === undefined;
    return missing && entry.defaultText !== undefined ? UNKNOWN : varying(value);
  }
  if (source.kind !== 'object') {
    return objectValue(new Map(), { open: true });
  }
  const taken = new Set(file.destructures.filter((other) => other.from === entry.from && other.kind !== 'rest').map((other) => other.prop));
  const members = new Map([...source.members].filter(([key]) => !taken.has(key)));
  return objectValue(members, { open: source.open, varies: source.varies });
}

function importedName(file: FileScope, name: string): Value {
  const declared = file.imports.find((entry) => entry.name === name);
  const path = declared?.path ?? findImportOf(file.parsed.source, name)?.spec;
  if (path === undefined) {
    return UNKNOWN;
  }
  if (MEDIA_SPEC.test(path)) {
    return { kind: 'asset', name, varies: false };
  }
  const imported: ImportedValue | undefined = file.input.importedValues?.[name];
  if (imported === undefined || imported.kind === 'function') {
    return UNKNOWN;
  }
  // A module's literal may use the module's own names, which are not this file's.
  return imported.kind === 'data' ? fromData(imported.value) : evaluateCode(imported.text, () => UNKNOWN);
}

// The names the loops around the tag bind, outermost first, each item read as
// the one on the copy the canvas shows (the picker's rule, dataSuggest.ts).
function loopScope(file: FileScope, outer: NameReader): NameReader {
  const heads = file.input.ancestorHeads ?? [];
  const lists: (number | undefined)[] = [];
  const bind = (indexes: readonly (number | undefined)[] | undefined): NameReader => {
    lists.length = 0;
    let read = outer;
    for (const [position, head] of heads.entries()) {
      read = oneLoop(file, { head, position, indexes }, read, lists);
    }
    return read;
  };
  const first = bind(undefined);
  const copy = file.input.selectedCopy;
  const marked = file.input.selectedItems?.length === heads.length ? file.input.selectedItems : undefined;
  const indexes = marked ?? (copy === undefined ? undefined : loopIndexesOfCopy(copy, lists));
  return indexes === undefined ? first : bind(indexes);
}

function oneLoop(
  file: FileScope,
  loop: { readonly head: string; readonly position: number; readonly indexes: readonly (number | undefined)[] | undefined },
  read: NameReader,
  lists: (number | undefined)[],
): NameReader {
  const head = parseLoopHead(loop.head);
  if (head === undefined) {
    // A head this cannot read binds names it cannot tell: no outer name is trusted past it.
    lists.push(undefined);
    return (name) => (mentions(loop.head, name) ? UNKNOWN : read(name));
  }
  const list = evaluateCode(head.source, read);
  lists.push(list.kind === 'array' && list.complete ? list.items.length : undefined);
  const index = file.input.itemIndex?.[head.item] ?? loop.indexes?.[loop.position] ?? 0;
  assert(Number.isSafeInteger(index), 'A loop item index is a whole number');
  const item = list.kind === 'array' ? itemOf(list.items, index) : UNKNOWN;
  return (name) => {
    if (name === head.item) {
      return item;
    }
    return name === head.index ? varying(primitive(index)) : read(name);
  };
}

function mentions(head: string, name: string): boolean {
  return new RegExp(`(?<![\\w$.])${escapeRegExp(name)}(?![\\w$])`).test(head);
}

// One item as an example, with the keys only other items have as ones it may pass.
function itemOf(items: readonly Value[], index: number): Value {
  const item = items[index];
  if (item === undefined) {
    return UNKNOWN;
  }
  if (item.kind !== 'object') {
    return varying(item);
  }
  const members = new Map(item.members);
  for (const other of items) {
    if (other.kind === 'object') {
      for (const [key, member] of other.members) {
        if (!members.has(key)) {
          members.set(key, { presence: 'maybe', value: member.value });
        }
      }
    }
  }
  return objectValue(members, { open: item.open, varies: true });
}
