// A project's code style (tabs or spaces, tab width, line width) read from its formatter's configuration and its
// .editorconfig, for the editors' own indentation (docs/formatting.md). Pure: main reads the files, these read the text.
// Config written as JavaScript is never run to read it; only data formats are read here (JSON, JSONC, simple YAML and
// TOML, .editorconfig). A value outside its bound is ignored, never trusted, so a malformed config only costs the hint.

import { assert } from '../../core/assert';
import { PLATFORM_LIMITS } from '../../core/limits';
import { toRecord } from '../../core/record';
import type { CodeStyle } from './formatterRegistry';

export const CODE_STYLE_LIMITS = {
  /** A config file of any length is read for style (AGENTS.md rule 11): the string ceiling. */
  sourceCharsMax: PLATFORM_LIMITS.stringUnitsMax,
  tabWidthMin: 1,
  tabWidthMax: 16,
  printWidthMin: 20,
  printWidthMax: 400,
} as const satisfies Record<string, number>;

/** `primary` with each field it leaves out taken from `fallback`. */
export function mergedStyle(primary: CodeStyle, fallback: CodeStyle): CodeStyle {
  const useTabs = primary.useTabs ?? fallback.useTabs;
  const tabWidth = primary.tabWidth ?? fallback.tabWidth;
  const printWidth = primary.printWidth ?? fallback.printWidth;
  const merged = {
    ...(useTabs === undefined ? {} : { useTabs }),
    ...(tabWidth === undefined ? {} : { tabWidth }),
    ...(printWidth === undefined ? {} : { printWidth }),
  };
  assert(Object.keys(merged).length <= 3, 'mergedStyle: three fields at most');
  return merged;
}

/** Prettier's or Oxfmt's option names in an object (a parsed config, package.json's `prettier` key). */
export function styleFromPrettierOptions(input: unknown): CodeStyle {
  const value = toRecord(input);
  if (value === undefined) {
    return {};
  }
  return styleOf({ useTabs: value['useTabs'], tabWidth: value['tabWidth'], printWidth: value['printWidth'] });
}

/** A `.prettierrc` in any data form: JSON, JSON5 written as JSON, simple YAML or TOML. */
export function styleFromPrettierSource(source: string, fileName: string): CodeStyle {
  if (source.length > CODE_STYLE_LIMITS.sourceCharsMax) {
    return {};
  }
  if (fileName.endsWith('.toml')) {
    return styleFromPrettierOptions(simpleAssignments(source, '='));
  }
  const json = parseJsonc(source);
  if (json !== undefined) {
    return styleFromPrettierOptions(json);
  }
  if (fileName.endsWith('.json') || fileName.endsWith('.json5')) {
    return {};
  }
  return styleFromPrettierOptions(simpleAssignments(source, ':'));
}

/** Biome's `formatter` block: `indentStyle`, `indentWidth`, `lineWidth`. */
export function styleFromBiomeSource(source: string): CodeStyle {
  if (source.length > CODE_STYLE_LIMITS.sourceCharsMax) {
    return {};
  }
  const formatter = toRecord(toRecord(parseJsonc(source))?.['formatter']);
  if (formatter === undefined) {
    return {};
  }
  const indentStyle = formatter['indentStyle'];
  return styleOf({
    useTabs: indentStyle === 'tab' ? true : indentStyle === 'space' ? false : undefined,
    tabWidth: formatter['indentWidth'],
    printWidth: formatter['lineWidth'],
  });
}

/** `.oxfmtrc.json(c)`: Prettier's option names. */
export function styleFromOxfmtSource(source: string): CodeStyle {
  if (source.length > CODE_STYLE_LIMITS.sourceCharsMax) {
    return {};
  }
  return styleFromPrettierOptions(parseJsonc(source));
}

/** `.editorconfig`'s `[*]` section (the one every file falls under): indent style and size, tab width, line length. */
export function styleFromEditorConfig(source: string): CodeStyle {
  if (source.length > CODE_STYLE_LIMITS.sourceCharsMax) {
    return {};
  }
  const lines = source.split(/\r?\n/);
  const fields = new Map<string, string>();
  let inAll = false;
  for (const raw of lines) {
    const line = raw.trim();
    if (line.startsWith('[')) {
      inAll = line === '[*]';
    } else if (inAll) {
      const equals = line.indexOf('=');
      if (equals > 0 && !line.startsWith('#') && !line.startsWith(';')) {
        fields.set(
          line.slice(0, equals).trim().toLowerCase(),
          line
            .slice(equals + 1)
            .trim()
            .toLowerCase(),
        );
      }
    }
  }
  const style = fields.get('indent_style');
  const size = fields.get('indent_size');
  const tabWidth = fields.get('tab_width') ?? (size === 'tab' ? undefined : size);
  const length = fields.get('max_line_length');
  return styleOf({
    useTabs: style === 'tab' ? true : style === 'space' ? false : undefined,
    tabWidth: tabWidth === undefined ? undefined : Number(tabWidth),
    printWidth: length === undefined || length === 'off' ? undefined : Number(length),
  });
}

/**
 * JSON with comments and trailing commas (JSONC, what Biome and Oxfmt accept), or undefined when it does not parse.
 * Comments are removed outside strings only, so a URL inside a string keeps its `//`.
 */
export function parseJsonc(source: string): unknown {
  if (source.length > CODE_STYLE_LIMITS.sourceCharsMax) {
    return undefined;
  }
  let output = '';
  let index = 0;
  let inString = false;
  while (index < source.length) {
    const character = source[index] ?? '';
    const next = source[index + 1] ?? '';
    if (inString) {
      output += character;
      if (character === '\\') {
        output += next;
        index += 2;
        continue;
      }
      if (character === '"') {
        inString = false;
      }
      index += 1;
    } else if (character === '"') {
      inString = true;
      output += character;
      index += 1;
    } else if (character === '/' && next === '/') {
      const end = source.indexOf('\n', index);
      index = end === -1 ? source.length : end;
    } else if (character === '/' && next === '*') {
      const end = source.indexOf('*/', index + 2);
      index = end === -1 ? source.length : end + 2;
    } else {
      output += character;
      index += 1;
    }
  }
  assert(output.length <= source.length, 'parseJsonc: removing comments never grows the text');
  try {
    return JSON.parse(output.replace(/,(\s*[}\]])/g, '$1')) as unknown;
  } catch {
    return undefined;
  }
}

// `key: value` (YAML) or `key = value` (TOML) lines at the top level, enough for a flat .prettierrc. Nested keys
// (an `overrides` list) are indented and skipped, so an override's tabWidth never reads as the project's.
function simpleAssignments(source: string, separator: ':' | '='): Readonly<Record<string, unknown>> {
  const fields: Record<string, unknown> = {};
  for (const line of source.split(/\r?\n/)) {
    const at = line.indexOf(separator);
    if (at > 0 && !/^\s/.test(line) && !line.startsWith('#')) {
      const key = line.slice(0, at).trim();
      const raw = line
        .slice(at + 1)
        .replace(/\s#.*$/, '')
        .trim();
      fields[key] = raw === 'true' ? true : raw === 'false' ? false : /^\d+$/.test(raw) ? Number(raw) : raw;
    }
  }
  return fields;
}

// Each field kept only when it is the right kind and within its bound.
function styleOf(input: { readonly useTabs: unknown; readonly tabWidth: unknown; readonly printWidth: unknown }): CodeStyle {
  const useTabs = typeof input.useTabs === 'boolean' ? input.useTabs : undefined;
  const tabWidth = boundedInteger(input.tabWidth, CODE_STYLE_LIMITS.tabWidthMin, CODE_STYLE_LIMITS.tabWidthMax);
  const printWidth = boundedInteger(input.printWidth, CODE_STYLE_LIMITS.printWidthMin, CODE_STYLE_LIMITS.printWidthMax);
  return {
    ...(useTabs === undefined ? {} : { useTabs }),
    ...(tabWidth === undefined ? {} : { tabWidth }),
    ...(printWidth === undefined ? {} : { printWidth }),
  };
}

function boundedInteger(input: unknown, minimum: number, maximum: number): number | undefined {
  if (typeof input !== 'number' || !Number.isSafeInteger(input)) {
    return undefined;
  }
  if (input < minimum) {
    return undefined;
  }
  return input <= maximum ? input : undefined;
}
