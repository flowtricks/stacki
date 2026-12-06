// `.stacki/audits.json`: how a project audits itself. It is tracked, so the
// whole team shares one list of ignored findings (each with the note someone
// left, when they left one) and one configuration of the checks: which run and how loud, the
// design-token rules, and the placeholder phrases.
//
//   {
//     "version": 2,
//     "ignored": [{ "id": "img-alt|src/pages/index.astro|0.3|src=\"/a.png\"", "reason": "Decorative hero" }, { "id": "…" }],
//     "ignoredPages": [{ "file": "src/pages/legal.astro", "reason": "Copy comes from the lawyers" }],
//     "checks": { "token-value": { "enabled": false }, "token-color": { "priority": "high" } },
//     "tokens": { "properties": ["border-radius", "gap"], "colors": true, "px": true, "remOutsideVariables": true, "sizes": true, "allowed": ["1px", "100%"], "allowedUnits": ["em"] },
//     "placeholders": ["lorem ipsum", "button text"],
//   }
//
// `customAudits` is retired: an older Stacki let a project write its own regular-expression audits there, and the
// project's own ESLint, Stylelint and Lighthouse CI audits replace them (docs/lint-audits.md). A file that still holds the
// field reads as before and the field is kept exactly as written on every save, so nothing a team wrote is lost silently;
// nothing runs it, and the Audits panel says so once (src/features/audits/retiredCustomAudits.ts).
//
// One file, not a second `.stacki/lint.json`: ignores and settings are both "how
// this project's audit behaves", are edited from the same panel and Settings tab,
// and one file means one write witnessed against one set of bytes. Version 1
// (ignores only) still reads; it is written back as version 2. `ignoredPages` is
// optional and written only when there is one: a file without it reads as before,
// and a page entry silences every finding of every check in that file, while the
// per-finding `ignored` entries stay untouched whether the page is ignored or not.
//
// A reason is optional: ignoring is one click, and a note is extra. An entry
// without one is written without the field, and files written when a reason was
// required read as before, their reasons kept.
//
// An id is the finding's own (shared/page/auditFindings.ts findingId), so an
// ignore follows the finding while the file holds still and lapses when the
// markup it named moves. The parser is the boundary: a hand-edited file is
// checked in full, bounds included, before the panel reads a single entry.
import { assert } from '../core/assert';
import { toArray, toRecord } from '../core/record';

export const AUDIT_IGNORES_FILE = '.stacki/audits.json';

export const AUDIT_IGNORE_LIMITS = {
  entriesMax: 2_000,
  pagesMax: 500,
  idCharsMax: 1_024,
  reasonCharsMax: 500,
  checksMax: 100,
  listItemsMax: 200,
  listItemCharsMax: 120,
} as const satisfies Record<string, number>;

export interface AuditIgnore {
  readonly id: string;
  /** Why it is ignored, when someone said; undefined for a plain ignore. */
  readonly reason: string | undefined;
}

/** A whole page or file ignored: every finding in `file` (project-relative), whatever the check. */
export interface AuditIgnoredPage {
  readonly file: string;
  /** Why the page is ignored, when someone said; undefined for a plain ignore. */
  readonly reason: string | undefined;
}

export const AUDIT_SETTING_PRIORITIES = ['high', 'medium', 'low'] as const;
export type AuditSettingPriority = (typeof AUDIT_SETTING_PRIORITIES)[number];

/** One check's override: off, or louder or quieter than its default. */
export interface AuditCheckSetting {
  readonly enabled: boolean;
  readonly priority: AuditSettingPriority | undefined;
}

/** The design-token linter's rules. */
export interface AuditTokenSettings {
  /** Properties whose values must come from variables; `padding*` matches every padding longhand. */
  readonly properties: readonly string[];
  /** Raw hex, rgb() and hsl() colours are flagged. */
  readonly colors: boolean;
  /** Any px value outside a variable definition is flagged. */
  readonly px: boolean;
  /** Any rem value outside a variable definition is flagged. */
  readonly remOutsideVariables: boolean;
  /**
   * Raw widths and heights (width, height, inline-size, block-size and their min and max; shared/page/auditTokens.ts
   * SIZE_PROPERTIES) are flagged. Off by default and when absent from the file: a component's own size is not a token.
   */
  readonly sizes: boolean;
  /** Raw values that are fine as written, compared lower-cased: `0`, `auto`, `1px`, `100%`. */
  readonly allowed: readonly string[];
  /**
   * Units whose raw values are fine as written on every property (`padding-inline-end: 3em`), from AUDIT_ALLOWABLE_UNITS.
   * Absent in the file reads as the default, `["em"]`: em follows the font size, so it is fine without a variable unless the
   * project turns Flag em on, which writes the list explicitly (an empty list flags every unit).
   */
  readonly allowedUnits: readonly AuditAllowableUnit[];
}

/**
 * The units a project may allow as written. px and rem are not here: they are the units the design tokens are written in,
 * and each already has its own switch (`px`, `remOutsideVariables`), so allowing them here would contradict those.
 */
export const AUDIT_ALLOWABLE_UNITS = ['em', '%', 'vw', 'vh', 'vmin', 'vmax', 'svh', 'dvh', 'lvh', 'ch', 'ex', 'cqw', 'cqh', 'pt'] as const;
export type AuditAllowableUnit = (typeof AUDIT_ALLOWABLE_UNITS)[number];

/** The units Settings and the panel switch together: one switch for em, one for %, one for every viewport unit, one for ch and ex. */
export const AUDIT_UNIT_GROUPS = {
  em: ['em'],
  percent: ['%'],
  viewport: ['vw', 'vh', 'vmin', 'vmax', 'svh', 'dvh', 'lvh'],
  character: ['ch', 'ex'],
} as const satisfies Record<string, readonly AuditAllowableUnit[]>;
export type AuditUnitGroup = keyof typeof AUDIT_UNIT_GROUPS;
export const AUDIT_UNIT_GROUP_IDS = ['em', 'percent', 'viewport', 'character'] as const satisfies readonly AuditUnitGroup[];

/** The unit of a raw number token (`3em` → `em`, `-50%` → `%`), lower-cased; empty for a unitless number. */
export function tokenUnit(token: string): string {
  const unit = token.replace(/^-?(?:\d+\.?\d*|\.\d+)/, '').toLowerCase();
  assert(unit.length < token.length || token.length === 0, 'tokenUnit: a token starts with its number');
  return unit;
}

/** The unit group a raw token's unit belongs to, when it is one Settings can allow. */
export function unitGroupOf(token: string): AuditUnitGroup | undefined {
  const unit = tokenUnit(token);
  return AUDIT_UNIT_GROUP_IDS.find((group) => AUDIT_UNIT_GROUPS[group].some((member) => member === unit));
}

/** Whether every unit in `group` is allowed as written. */
export function unitGroupAllowed(settings: Pick<AuditTokenSettings, 'allowedUnits'>, group: AuditUnitGroup): boolean {
  const members: readonly AuditAllowableUnit[] = AUDIT_UNIT_GROUPS[group];
  assert(members.length > 0, 'unitGroupAllowed: a group has units');
  return members.every((unit) => settings.allowedUnits.includes(unit));
}

/** The token rules with `group`'s units allowed as written (`allowed`) or flagged again; other units are kept as they were. */
export function withUnitGroup(settings: AuditTokenSettings, group: AuditUnitGroup, allowed: 'allowed' | 'flagged'): AuditTokenSettings {
  const members: readonly AuditAllowableUnit[] = AUDIT_UNIT_GROUPS[group];
  const others = settings.allowedUnits.filter((unit) => !members.includes(unit));
  const next = allowed === 'allowed' ? [...others, ...members] : others;
  // Kept in the list's own order, so the file does not change when the same switches are set in another order.
  const allowedUnits = AUDIT_ALLOWABLE_UNITS.filter((unit) => next.includes(unit));
  assert(allowedUnits.length <= AUDIT_ALLOWABLE_UNITS.length, 'withUnitGroup: bounded by the known units');
  return { ...settings, allowedUnits };
}

export interface AuditFile {
  readonly version: 2;
  /** Unique by id, in the order they were added. */
  readonly ignored: readonly AuditIgnore[];
  /** Pages ignored whole, unique by file, in the order they were added. */
  readonly ignoredPages: readonly AuditIgnoredPage[];
  /** Overrides by check id; a check not named keeps its defaults. */
  readonly checks: Readonly<Record<string, AuditCheckSetting>>;
  readonly tokens: AuditTokenSettings;
  /** Phrases that mark copy as placeholder: one word must be the whole text, several may be part of it. */
  readonly placeholders: readonly string[];
  /**
   * The retired `customAudits` field exactly as the file holds it (any JSON value); absent when the file has none.
   * Never read for meaning: it is only written back, so a save never drops what an older Stacki wrote.
   */
  readonly retiredCustomAudits?: unknown;
}

/** Kept for callers that only read and write ignores. */
export type AuditIgnores = AuditFile;

export const DEFAULT_TOKEN_SETTINGS: AuditTokenSettings = {
  properties: ['border-radius', 'gap', 'row-gap', 'column-gap', 'font-size', 'line-height', 'letter-spacing', 'padding*', 'margin*', 'width', 'max-width'],
  colors: true,
  px: true,
  remOutsideVariables: false,
  sizes: false,
  allowed: ['0', 'auto', 'inherit', 'initial', 'unset', 'currentcolor', 'transparent', 'none', 'normal', '100%'],
  // The em unit is relative to the font size by design (Lumos pads with it), so it is fine as written unless the project says otherwise.
  allowedUnits: ['em'],
};

export const DEFAULT_PLACEHOLDERS: readonly string[] = [
  'lorem',
  'lorem ipsum',
  'ipsum dolor',
  'dolor sit amet',
  'button text',
  'heading',
  'subheading',
  'text alongside',
  'your text here',
  'sample text',
  'body text',
  'link text',
  'title goes here',
  'placeholder',
  'example',
  'example text',
  'heading text',
  'paragraph text',
  'add your text',
  'text goes here',
];

export const EMPTY_AUDIT_IGNORES: AuditFile = {
  version: 2,
  ignored: [],
  ignoredPages: [],
  checks: {},
  tokens: DEFAULT_TOKEN_SETTINGS,
  placeholders: DEFAULT_PLACEHOLDERS,
};

/** Whether the file still holds retired custom audits worth a word to the person: the field, and not an empty list. */
export function hasRetiredCustomAudits(file: Pick<AuditFile, 'retiredCustomAudits'>): boolean {
  if (file.retiredCustomAudits === undefined) {
    return false;
  }
  if (Array.isArray(file.retiredCustomAudits)) {
    return file.retiredCustomAudits.length > 0;
  }
  return true;
}

const TOP_FIELDS = ['version', 'ignored', 'ignoredPages', 'checks', 'tokens', 'placeholders', 'customAudits'] as const;
const TOKEN_FIELDS = ['properties', 'colors', 'px', 'remOutsideVariables', 'sizes', 'allowed', 'allowedUnits'] as const;

/** The file's value, or a throw naming the first field that is wrong. */
export function parseAuditIgnores(input: unknown): AuditFile {
  const value = toRecord(input);
  if (value === undefined) {
    throw new Error('Audit ignores: expected an object');
  }
  for (const key of Object.keys(value)) {
    if (!TOP_FIELDS.some((field) => field === key)) {
      throw new Error(`Audit ignores: unknown field "${key}"`);
    }
  }
  const version = value['version'];
  if (version !== 1 && version !== 2) {
    throw new Error('Audit ignores: unsupported version');
  }
  if (
    version === 1 &&
    (value['checks'] !== undefined || value['tokens'] !== undefined || value['placeholders'] !== undefined || value['customAudits'] !== undefined)
  ) {
    throw new Error('Audit ignores: settings need version 2');
  }
  const list = toArray(value['ignored']);
  if (list === undefined) {
    throw new Error('Audit ignores.ignored: expected an array');
  }
  if (list.length > AUDIT_IGNORE_LIMITS.entriesMax) {
    throw new Error(`Audit ignores.ignored: more than ${AUDIT_IGNORE_LIMITS.entriesMax} entries`);
  }
  const ignored = list.map((entry, index) => parseAuditIgnore(entry, index));
  if (new Set(ignored.map((entry) => entry.id)).size !== ignored.length) {
    throw new Error('Audit ignores.ignored: an id is listed twice');
  }
  assert(ignored.length <= AUDIT_IGNORE_LIMITS.entriesMax, 'parseAuditIgnores: the list is bounded');
  return {
    version: 2,
    ignored,
    ignoredPages: parseIgnoredPages(value['ignoredPages']),
    checks: value['checks'] === undefined ? {} : parseChecks(value['checks']),
    tokens: value['tokens'] === undefined ? DEFAULT_TOKEN_SETTINGS : parseTokens(value['tokens']),
    placeholders: value['placeholders'] === undefined ? DEFAULT_PLACEHOLDERS : parseList(value['placeholders'], 'Audit settings.placeholders'),
    ...(value['customAudits'] === undefined ? {} : { retiredCustomAudits: value['customAudits'] }),
  };
}

function parseIgnoredPages(input: unknown): readonly AuditIgnoredPage[] {
  if (input === undefined) {
    return [];
  }
  const list = toArray(input);
  if (list === undefined) {
    throw new Error('Audit ignores.ignoredPages: expected an array');
  }
  if (list.length > AUDIT_IGNORE_LIMITS.pagesMax) {
    throw new Error(`Audit ignores.ignoredPages: more than ${AUDIT_IGNORE_LIMITS.pagesMax} entries`);
  }
  const pages = list.map((entry, index): AuditIgnoredPage => {
    const where = `Audit ignores.ignoredPages[${index}]`;
    const value = toRecord(entry);
    if (value === undefined) {
      throw new Error(`${where}: expected an object`);
    }
    for (const key of Object.keys(value)) {
      if (key !== 'file' && key !== 'reason') {
        throw new Error(`${where}: unknown field "${key}"`);
      }
    }
    const file = value['file'];
    if (typeof file !== 'string' || file.length === 0 || file.startsWith('/')) {
      throw new Error(`${where}.file: expected a project-relative path`);
    }
    if (file.length > AUDIT_IGNORE_LIMITS.idCharsMax) {
      throw new Error(`${where}.file: longer than ${AUDIT_IGNORE_LIMITS.idCharsMax} characters`);
    }
    return { file, reason: parseReason(value['reason'], where) };
  });
  if (new Set(pages.map((page) => page.file)).size !== pages.length) {
    throw new Error('Audit ignores.ignoredPages: a file is listed twice');
  }
  return pages;
}

function parseAuditIgnore(input: unknown, index: number): AuditIgnore {
  assert(Number.isSafeInteger(index), 'parseAuditIgnore: an index is an integer');
  const where = `Audit ignores.ignored[${index}]`;
  const value = toRecord(input);
  if (value === undefined) {
    throw new Error(`${where}: expected an object`);
  }
  for (const key of Object.keys(value)) {
    if (key !== 'id' && key !== 'reason') {
      throw new Error(`${where}: unknown field "${key}"`);
    }
  }
  const id = value['id'];
  if (typeof id !== 'string' || id.length === 0) {
    throw new Error(`${where}.id: expected a non-empty string`);
  }
  if (id.length > AUDIT_IGNORE_LIMITS.idCharsMax) {
    throw new Error(`${where}.id: longer than ${AUDIT_IGNORE_LIMITS.idCharsMax} characters`);
  }
  return { id, reason: parseReason(value['reason'], where) };
}

// An entry's reason: absent is a plain ignore; present, it is a note someone wrote, so it must say something.
function parseReason(input: unknown, where: string): string | undefined {
  if (input === undefined) {
    return undefined;
  }
  if (typeof input !== 'string' || input.trim().length === 0) {
    throw new Error(`${where}.reason: expected a non-empty string when present`);
  }
  if (input.length > AUDIT_IGNORE_LIMITS.reasonCharsMax) {
    throw new Error(`${where}.reason: longer than ${AUDIT_IGNORE_LIMITS.reasonCharsMax} characters`);
  }
  return input;
}

function parseChecks(input: unknown): Readonly<Record<string, AuditCheckSetting>> {
  const value = toRecord(input);
  if (value === undefined) {
    throw new Error('Audit settings.checks: expected an object');
  }
  const entries = Object.entries(value);
  if (entries.length > AUDIT_IGNORE_LIMITS.checksMax) {
    throw new Error(`Audit settings.checks: more than ${AUDIT_IGNORE_LIMITS.checksMax} checks`);
  }
  const checks: Record<string, AuditCheckSetting> = {};
  for (const [id, raw] of entries) {
    const where = `Audit settings.checks.${id}`;
    if (!/^[a-z0-9-]{1,40}$/.test(id)) {
      throw new Error(`${where}: not a check id`);
    }
    const setting = toRecord(raw);
    if (setting === undefined) {
      throw new Error(`${where}: expected an object`);
    }
    for (const key of Object.keys(setting)) {
      if (key !== 'enabled' && key !== 'priority') {
        throw new Error(`${where}: unknown field "${key}"`);
      }
    }
    const enabled = setting['enabled'] ?? true;
    if (typeof enabled !== 'boolean') {
      throw new Error(`${where}.enabled: expected a boolean`);
    }
    const priority = setting['priority'];
    const known = AUDIT_SETTING_PRIORITIES.find((candidate) => candidate === priority);
    if (priority !== undefined && known === undefined) {
      throw new Error(`${where}.priority: expected high, medium or low`);
    }
    checks[id] = { enabled, priority: known };
  }
  return checks;
}

function parseTokens(input: unknown): AuditTokenSettings {
  const value = toRecord(input);
  if (value === undefined) {
    throw new Error('Audit settings.tokens: expected an object');
  }
  for (const key of Object.keys(value)) {
    if (!TOKEN_FIELDS.some((field) => field === key)) {
      throw new Error(`Audit settings.tokens: unknown field "${key}"`);
    }
  }
  const flag = (key: 'colors' | 'px' | 'remOutsideVariables' | 'sizes'): boolean => {
    const raw = value[key] ?? DEFAULT_TOKEN_SETTINGS[key];
    if (typeof raw !== 'boolean') {
      throw new Error(`Audit settings.tokens.${key}: expected a boolean`);
    }
    return raw;
  };
  return {
    properties: value['properties'] === undefined ? DEFAULT_TOKEN_SETTINGS.properties : parseList(value['properties'], 'Audit settings.tokens.properties'),
    colors: flag('colors'),
    px: flag('px'),
    remOutsideVariables: flag('remOutsideVariables'),
    sizes: flag('sizes'),
    allowed:
      value['allowed'] === undefined
        ? DEFAULT_TOKEN_SETTINGS.allowed
        : parseList(value['allowed'], 'Audit settings.tokens.allowed').map((item) => item.toLowerCase()),
    allowedUnits: value['allowedUnits'] === undefined ? DEFAULT_TOKEN_SETTINGS.allowedUnits : parseAllowedUnits(value['allowedUnits']),
  };
}

// The allowed units: an array of strings like any list, read leniently past that. A unit Stacki does not know (a typo, or
// px and rem, which have their own switches) is dropped rather than failing the whole file, so one hand-edited slip
// never turns the audit off; case and repeats do not matter, and the result is in AUDIT_ALLOWABLE_UNITS order.
function parseAllowedUnits(input: unknown): readonly AuditAllowableUnit[] {
  const items = parseList(input, 'Audit settings.tokens.allowedUnits').map((item) => item.toLowerCase());
  const units = AUDIT_ALLOWABLE_UNITS.filter((unit) => items.includes(unit));
  assert(units.length <= items.length, 'parseAllowedUnits: never more units than were written');
  return units;
}

function parseList(input: unknown, where: string): readonly string[] {
  const list = toArray(input);
  if (list === undefined) {
    throw new Error(`${where}: expected an array`);
  }
  if (list.length > AUDIT_IGNORE_LIMITS.listItemsMax) {
    throw new Error(`${where}: more than ${AUDIT_IGNORE_LIMITS.listItemsMax} items`);
  }
  return list.map((item, index) => {
    if (typeof item !== 'string' || item.trim().length === 0) {
      throw new Error(`${where}[${index}]: expected a non-empty string`);
    }
    if (item.length > AUDIT_IGNORE_LIMITS.listItemCharsMax) {
      throw new Error(`${where}[${index}]: longer than ${AUDIT_IGNORE_LIMITS.listItemCharsMax} characters`);
    }
    return item.trim();
  });
}

/** The file's text, or the defaults when there is none. A malformed file throws: it is never silently replaced. */
export function parseAuditIgnoresSource(source: string | undefined): AuditFile {
  if (source === undefined) {
    return EMPTY_AUDIT_IGNORES;
  }
  const input: unknown = JSON.parse(source);
  return parseAuditIgnores(input);
}

/** The file's text: two-space JSON with a trailing newline. Settings at their defaults are left out, so the file says only what the project chose. */
export function serializeAuditIgnores(value: AuditFile): string {
  assert(value.ignored.length <= AUDIT_IGNORE_LIMITS.entriesMax, 'serializeAuditIgnores: the list is bounded');
  const same = (left: unknown, right: unknown): boolean => JSON.stringify(left) === JSON.stringify(right);
  const body = {
    version: 2,
    ignored: value.ignored.map((entry) => ({ id: entry.id, ...reasonField(entry.reason) })),
    ...(value.ignoredPages.length === 0 ? {} : { ignoredPages: value.ignoredPages.map((page) => ({ file: page.file, ...reasonField(page.reason) })) }),
    ...(Object.keys(value.checks).length === 0 ? {} : { checks: serializedChecks(value.checks) }),
    ...(same(value.tokens, DEFAULT_TOKEN_SETTINGS) ? {} : { tokens: serializedTokens(value.tokens) }),
    ...(same(value.placeholders, DEFAULT_PLACEHOLDERS) ? {} : { placeholders: value.placeholders }),
    ...(value.retiredCustomAudits === undefined ? {} : { customAudits: value.retiredCustomAudits }),
  };
  const text = `${JSON.stringify(body, undefined, 2)}\n`;
  assert(parseAuditIgnoresSource(text).ignored.length === value.ignored.length, 'serializeAuditIgnores: what is written reads back');
  return text;
}

/** The `reason` key, only when there is one: a plain ignore writes no field. */
function reasonField(reason: string | undefined): { readonly reason?: string } {
  return reason === undefined ? {} : { reason };
}

// The token rules as written: `sizes` off and `allowedUnits` at its default are left out (both read back as their defaults), so
// a project that changes neither writes a file an older Stacki, whose parser does not know the fields, still reads. Any other
// list is written as it is, an empty one included: an absent field reads as the default (em allowed), so "flag every unit"
// must be said.
function serializedTokens(
  tokens: AuditTokenSettings,
): Omit<AuditTokenSettings, 'allowedUnits' | 'sizes'> & { readonly sizes?: true; readonly allowedUnits?: readonly AuditAllowableUnit[] } {
  const { allowedUnits, sizes, ...rest } = tokens;
  const atDefault = JSON.stringify(allowedUnits) === JSON.stringify(DEFAULT_TOKEN_SETTINGS.allowedUnits);
  return { ...rest, ...(sizes ? { sizes: true } : {}), ...(atDefault ? {} : { allowedUnits }) };
}

function serializedChecks(checks: Readonly<Record<string, AuditCheckSetting>>): Record<string, { enabled?: boolean; priority?: AuditSettingPriority }> {
  const out: Record<string, { enabled?: boolean; priority?: AuditSettingPriority }> = {};
  for (const [id, setting] of Object.entries(checks)) {
    out[id] = { ...(setting.enabled ? {} : { enabled: false }), ...(setting.priority === undefined ? {} : { priority: setting.priority }) };
  }
  return out;
}

/** The file with `entry` added, or its reason replaced when the id is already there. A blank reason is no reason. */
export function withIgnore(value: AuditFile, entry: AuditIgnore): AuditFile {
  assert(entry.id.length > 0, 'withIgnore: an entry has an id');
  const kept = value.ignored.filter((existing) => existing.id !== entry.id);
  if (kept.length >= AUDIT_IGNORE_LIMITS.entriesMax) {
    throw new Error(`At most ${AUDIT_IGNORE_LIMITS.entriesMax} findings can be ignored`);
  }
  const next = { ...value, ignored: [...kept, { id: entry.id, reason: cleanReason(entry.reason) }] };
  assert(next.ignored.length <= value.ignored.length + 1, 'withIgnore: adds at most one entry');
  return next;
}

/** The file with `file` ignored whole, or its reason replaced when it already is. A blank reason is no reason. */
export function withIgnoredPage(value: AuditFile, entry: AuditIgnoredPage): AuditFile {
  assert(entry.file.length > 0, 'withIgnoredPage: an entry has a file');
  const kept = value.ignoredPages.filter((existing) => existing.file !== entry.file);
  if (kept.length >= AUDIT_IGNORE_LIMITS.pagesMax) {
    throw new Error(`At most ${AUDIT_IGNORE_LIMITS.pagesMax} pages can be ignored`);
  }
  const next = { ...value, ignoredPages: [...kept, { file: entry.file, reason: cleanReason(entry.reason) }] };
  assert(next.ignoredPages.length <= value.ignoredPages.length + 1, 'withIgnoredPage: adds at most one entry');
  return next;
}

/** A reason as the file keeps it: trimmed and bounded, or undefined when there is nothing to keep. */
function cleanReason(reason: string | undefined): string | undefined {
  const trimmed = reason?.trim() ?? '';
  return trimmed.length === 0 ? undefined : trimmed.slice(0, AUDIT_IGNORE_LIMITS.reasonCharsMax);
}

/** The file without the whole-page ignore for `file`; finding-level ignores in it stay. */
export function withoutIgnoredPage(value: AuditFile, file: string): AuditFile {
  const ignoredPages = value.ignoredPages.filter((entry) => entry.file !== file);
  assert(ignoredPages.length >= value.ignoredPages.length - 1, 'withoutIgnoredPage: removes at most one entry');
  return { ...value, ignoredPages };
}

/** The file with no ignores at all (findings or pages); checks and settings stay as written. */
export function withoutAnyIgnores(value: AuditFile): AuditFile {
  return { ...value, ignored: [], ignoredPages: [] };
}

/** The file without the entry for `id`. */
export function withoutIgnore(value: AuditFile, id: string): AuditFile {
  const ignored = value.ignored.filter((entry) => entry.id !== id);
  assert(ignored.length >= value.ignored.length - 1, 'withoutIgnore: removes at most one entry');
  return { ...value, ignored };
}

/** The file with one check's setting replaced. */
export function withCheckSetting(value: AuditFile, id: string, setting: AuditCheckSetting): AuditFile {
  assert(/^[a-z0-9-]{1,40}$/.test(id), 'withCheckSetting: a check id');
  const checks = { ...value.checks };
  if (setting.enabled && setting.priority === undefined) {
    delete checks[id]; // Back to its defaults: nothing to write.
  } else {
    checks[id] = setting;
  }
  assert(Object.keys(checks).length <= AUDIT_IGNORE_LIMITS.checksMax, 'withCheckSetting: bounded');
  return { ...value, checks };
}

/** Whether `property` is one the token rules cover: an exact name, or a `prefix*` pattern. */
export function tokenProperty(settings: Pick<AuditTokenSettings, 'properties'>, property: string): boolean {
  const name = property.toLowerCase();
  return settings.properties.some((pattern) => (pattern.endsWith('*') ? name.startsWith(pattern.slice(0, -1)) : name === pattern.toLowerCase()));
}
