// What the project's own tools print, read at the boundary (AGENTS.md §2): ESLint's `--format json-with-metadata` and
// `--print-config`, the rule descriptions ESLint's API gives (lintDescribe in electron), Oxlint's `--format json`,
// `--print-config` and `--rules --format json`, Stylelint's `--formatter json`
// and `--print-config`, and Lighthouse CI's `.lighthouseci/assertion-results.json` with the Lighthouse reports beside it.
// Every value stays `unknown` until it passes here. A shape the tool would never print is `output-invalid`, not a crash:
// the tool is the outside world. Nothing is capped by count: a project with 40,000 findings gets 40,000 (rule 11);
// each string is bounded by the platform (core/boundary.ts `text`).
import { lintGeneratedFile } from './lintGenerated';
import { count, data, text, type Data } from '../../core/boundary';
import { toArray, toRecord } from '../../core/record';
import { err, ok, type Result } from '../../core/result';
import { lintAuditIcon } from './lintAuditIcon';
import type { LintFinding, LintFindingSeverity, LintSeverity, LintTool } from './lintAuditsTypes';
import {
  eslintSeverity,
  lintRuleCategory,
  lintRulePlugin,
  lighthouseSeverity,
  oxlintRuleId,
  oxlintSeverity,
  stylelintSetting,
  type StylelintSetting,
} from './lintRuleFacts';

export type ToolOutputResult<T> = Result<T, { readonly code: 'output-invalid'; readonly detail: string }>;

/** What a tool says about one rule: its own words and link. */
export interface ToolRuleMeta {
  readonly description?: string;
  readonly docsUrl?: string;
  readonly fixable: boolean;
}

export interface ToolReport {
  readonly findings: readonly LintFinding[];
  readonly fileCount: number;
  /** By rule id, what the tool said about the rules that reported. */
  readonly rulesMeta: ReadonlyMap<string, ToolRuleMeta>;
}

/** A rule as the tool's effective config holds it. */
export interface ToolRuleSetting {
  readonly severity: LintSeverity;
  readonly options: readonly Data[];
}

export interface ToolEffectiveConfig {
  readonly rules: ReadonlyMap<string, ToolRuleSetting>;
  /** The severity a rule written without one gets: Stylelint's `defaultSeverity`; always error for ESLint and Lighthouse CI. */
  readonly defaultSeverity: LintFindingSeverity;
}

/** Lighthouse's own words about an audit, from a report: its title, description, category and weight. */
export interface LighthouseAuditMeta {
  readonly title: string;
  readonly description?: string;
  readonly category?: string;
  readonly weight?: number;
}

/** A parse that throws on a shape the tool never prints; the caller turns it into `output-invalid`. */
function attempt<T>(what: string, read: () => T): ToolOutputResult<T> {
  try {
    return ok(read());
  } catch (failure: unknown) {
    return err({ code: 'output-invalid', detail: `${what}: ${failure instanceof Error ? failure.message : String(failure)}` });
  }
}

function recordOf(input: unknown, what: string): Record<string, unknown> {
  const value = toRecord(input);
  if (value === undefined) {
    throw new Error(`${what} is not an object`);
  }
  return value;
}

function arrayOf(input: unknown, what: string): readonly unknown[] {
  const value = toArray(input);
  if (value === undefined) {
    throw new Error(`${what} is not a list`);
  }
  return value;
}

function optionalText(input: unknown): string | undefined {
  // A JSON report writes absence as null or leaves the key out.
  if (input === undefined || input === null) {
    return undefined;
  }
  return text(input);
}

/** A 1-based position; a tool writes 0 or leaves it out for a file-level problem. */
function position(input: unknown): number | undefined {
  if (input === undefined || input === null) {
    return undefined;
  }
  const value = count(input);
  return value === 0 ? undefined : value;
}

/** An https or http link, or nothing: a link the panel opens must not be any other scheme. */
function webLink(input: unknown): string | undefined {
  const value = optionalText(input);
  if (value === undefined) {
    return undefined;
  }
  return /^https?:\/\/[^\s]+$/.test(value) ? value : undefined;
}

/**
 * A file the tool named, made project-relative and `/`-separated. `roots` are the spellings of the project folder
 * (as given and its real path), so a report from a linked temporary folder still lands inside the project. A file
 * outside every root keeps no `file` (the panel never names a path outside the project).
 */
export function projectRelativeFile(filePath: string, roots: readonly string[]): string | undefined {
  const slashed = filePath.split('\\').join('/');
  for (const root of roots) {
    const prefix = `${root.split('\\').join('/').replace(/\/+$/, '')}/`;
    if (slashed.startsWith(prefix)) {
      const relative = slashed.slice(prefix.length);
      return relative.length === 0 || relative.split('/').includes('..') ? undefined : relative;
    }
  }
  return undefined;
}

function findingOf(fields: Omit<LintFinding, 'category' | 'icon'> & { readonly lighthouseCategory?: string; readonly title?: string }): LintFinding {
  const { lighthouseCategory, title, ...finding } = fields;
  const category = lintRuleCategory(finding.tool, finding.ruleId, lighthouseCategory);
  const plugin = lintRulePlugin(finding.tool, finding.ruleId);
  const icon = lintAuditIcon({
    tool: finding.tool,
    ruleId: finding.ruleId,
    category,
    ...(plugin === undefined ? {} : { plugin }),
    ...(title === undefined ? {} : { title }),
  });
  return { ...finding, category, icon };
}

function withPlace(
  base: Omit<LintFinding, 'category' | 'icon' | 'line' | 'column' | 'endLine' | 'endColumn' | 'file'>,
  file: string | undefined,
  place: { readonly line: unknown; readonly column: unknown; readonly endLine: unknown; readonly endColumn: unknown },
): Omit<LintFinding, 'category' | 'icon'> {
  const line = position(place.line);
  const column = position(place.column);
  const endLine = position(place.endLine);
  const endColumn = position(place.endColumn);
  return {
    ...base,
    ...(file === undefined ? {} : { file }),
    ...(line === undefined ? {} : { line }),
    ...(column === undefined ? {} : { column }),
    ...(endLine === undefined ? {} : { endLine }),
    ...(endColumn === undefined ? {} : { endColumn }),
  };
}

// ----- ESLint -----

function eslintRuleMeta(input: unknown): ToolRuleMeta {
  const meta = toRecord(input) ?? {};
  const docs = toRecord(meta['docs']) ?? {};
  const description = optionalText(docs['description']);
  const docsUrl = webLink(docs['url']);
  return {
    ...(description === undefined ? {} : { description }),
    ...(docsUrl === undefined ? {} : { docsUrl }),
    fixable: meta['fixable'] === 'code' || meta['fixable'] === 'whitespace',
  };
}

/** ESLint's `--format json-with-metadata`: `{ results: [{ filePath, messages }], metadata: { rulesMeta } }`. */
export function parseEslintReport(input: unknown, roots: readonly string[]): ToolOutputResult<ToolReport> {
  return attempt('ESLint report', () => {
    const report = recordOf(input, 'The report');
    const results = arrayOf(report['results'], 'results');
    const metadata = toRecord(report['metadata']) ?? {};
    const rulesMeta = new Map<string, ToolRuleMeta>();
    for (const [ruleId, meta] of Object.entries(toRecord(metadata['rulesMeta']) ?? {})) {
      rulesMeta.set(ruleId, eslintRuleMeta(meta));
    }
    const findings: LintFinding[] = [];
    let fileCount = 0;
    for (const entry of results) {
      const result = recordOf(entry, 'A result');
      const file = projectRelativeFile(text(result['filePath']), roots);
      if (file !== undefined && lintGeneratedFile(file)) {
        continue; // Generated, never the person's code, whatever the project's config lints (lintGenerated.ts).
      }
      fileCount += 1;
      for (const item of arrayOf(result['messages'], 'messages')) {
        findings.push(eslintFinding(recordOf(item, 'A message'), file, rulesMeta));
      }
    }
    return { findings, fileCount, rulesMeta };
  });
}

function eslintFinding(message: Record<string, unknown>, file: string | undefined, rulesMeta: ReadonlyMap<string, ToolRuleMeta>): LintFinding {
  // A message without a rule is ESLint's own: the file could not be parsed (`fatal`), or an unused disable comment.
  const ruleId = optionalText(message['ruleId']) ?? (message['fatal'] === true ? 'parse-error' : 'eslint');
  const severity = eslintSeverity(message['severity']);
  if (severity === undefined || severity === 'off') {
    throw new Error('A message has a severity of 1 or 2');
  }
  const meta = rulesMeta.get(ruleId);
  const fixable = toRecord(message['fix']) !== undefined;
  return findingOf({
    ...withPlace({ tool: 'eslint', ruleId, severity, message: text(message['message']), fixable }, file, {
      line: message['line'],
      column: message['column'],
      endLine: message['endLine'],
      endColumn: message['endColumn'],
    }),
    ...(meta?.docsUrl === undefined ? {} : { docsUrl: meta.docsUrl }),
    ...(meta?.description === undefined ? {} : { title: meta.description }),
  });
}

/** ESLint's `--print-config <file>`: `{ rules: { id: severity | [severity, ...options] } }`. */
export function parseEslintPrintConfig(input: unknown): ToolOutputResult<ToolEffectiveConfig> {
  return attempt('ESLint config', () => {
    const config = recordOf(input, 'The config');
    const rules = new Map<string, ToolRuleSetting>();
    for (const [ruleId, value] of Object.entries(toRecord(config['rules']) ?? {})) {
      const items = toArray(value);
      const severity = eslintSeverity(items === undefined ? value : items[0]);
      if (severity === undefined) {
        throw new Error(`${ruleId} has no severity ESLint writes`);
      }
      rules.set(ruleId, { severity, options: items === undefined ? [] : items.slice(1).map(data) });
    }
    return { rules, defaultSeverity: 'error' };
  });
}

/** What Stacki's describe step prints from ESLint's API: `{ id: { description?, url?, fixable? } }` (rule meta). */
export function parseEslintRuleDescriptions(input: unknown): ToolOutputResult<ReadonlyMap<string, ToolRuleMeta>> {
  return attempt('ESLint rule descriptions', () => {
    const described = new Map<string, ToolRuleMeta>();
    for (const [ruleId, value] of Object.entries(recordOf(input, 'The descriptions'))) {
      const entry = toRecord(value) ?? {};
      described.set(ruleId, eslintRuleMeta({ docs: { description: entry['description'], url: entry['url'] }, fixable: entry['fixable'] }));
    }
    return described;
  });
}

// ----- Oxlint -----

/**
 * A file an Oxlint report names: relative to the folder it ran in (the project), `/`-separated; an absolute one is made
 * project-relative like any tool's. A path that climbs out of the project keeps no `file`.
 */
function oxlintFile(filename: string, roots: readonly string[]): string | undefined {
  const slashed = filename.split('\\').join('/');
  if (slashed.startsWith('/') || /^[A-Za-z]:\//.test(slashed)) {
    return projectRelativeFile(slashed, roots);
  }
  const relative = slashed.replace(/^(\.\/)+/, '');
  return relative.length === 0 || relative.split('/').includes('..') ? undefined : relative;
}

function oxlintFindingSeverity(input: unknown): LintFindingSeverity {
  if (input === 'error') {
    return 'error';
  }
  // Oxlint's third level, `advice`, never fails a run: it reads as a warning.
  if (input === 'warning' || input === 'advice') {
    return 'warning';
  }
  throw new Error('A diagnostic is an error, a warning or advice');
}

/**
 * Oxlint's `--format json`: `{ diagnostics: [{ message, code?, severity, url?, filename, labels: [{ span: { line,
 * column } }] }], number_of_files }`. A diagnostic without a `code` is Oxlint's own: the file could not be parsed, so
 * it reads as one `parse-error` like ESLint's fatal message. The place is the first label's, in the file's own lines
 * (an .astro file's `<script>` and frontmatter are reported at their place in the .astro file).
 */
export function parseOxlintReport(input: unknown, roots: readonly string[]): ToolOutputResult<ToolReport> {
  return attempt('Oxlint report', () => {
    const report = recordOf(input, 'The report');
    const diagnostics = arrayOf(report['diagnostics'], 'diagnostics');
    const rulesMeta = new Map<string, ToolRuleMeta>();
    const findings: LintFinding[] = [];
    const generated = new Set<string>();
    for (const entry of diagnostics) {
      const diagnostic = recordOf(entry, 'A diagnostic');
      const file = oxlintFile(text(diagnostic['filename']), roots);
      if (file !== undefined && lintGeneratedFile(file)) {
        generated.add(file); // Generated, never the person's code, whatever the project's config lints (lintGenerated.ts).
        continue;
      }
      const code = optionalText(diagnostic['code']);
      const ruleId = code === undefined ? 'parse-error' : oxlintRuleId(code);
      const docsUrl = webLink(diagnostic['url']);
      if (code !== undefined && !rulesMeta.has(ruleId)) {
        rulesMeta.set(ruleId, { ...(docsUrl === undefined ? {} : { docsUrl }), fixable: false });
      }
      const labels = toArray(diagnostic['labels']) ?? [];
      const span = toRecord(toRecord(labels[0])?.['span']) ?? {};
      findings.push(
        findingOf({
          ...withPlace(
            { tool: 'oxlint', ruleId, severity: oxlintFindingSeverity(diagnostic['severity']), message: text(diagnostic['message']), fixable: false },
            file,
            { line: span['line'], column: span['column'], endLine: undefined, endColumn: undefined },
          ),
          ...(docsUrl === undefined ? {} : { docsUrl }),
        }),
      );
    }
    // Oxlint counts the files it read; the generated ones it was not told to skip are taken back out.
    const read = count(report['number_of_files'] ?? 0);
    return { findings, fileCount: Math.max(0, read - generated.size), rulesMeta };
  });
}

/**
 * Oxlint's `--print-config`: the config it resolved, `{ rules: { id: severity | [severity, ...options] } }`, every rule a
 * category turns on written out. A rule's id is the config's spelling (oxlintRuleId).
 */
export function parseOxlintPrintConfig(input: unknown): ToolOutputResult<ToolEffectiveConfig> {
  return attempt('Oxlint config', () => {
    const config = recordOf(input, 'The config');
    const rules = new Map<string, ToolRuleSetting>();
    for (const [written, value] of Object.entries(toRecord(config['rules']) ?? {})) {
      const items = toArray(value);
      const severity = oxlintSeverity(items === undefined ? value : items[0]);
      if (severity === undefined) {
        throw new Error(`${written} has no severity Oxlint writes`);
      }
      rules.set(oxlintRuleId(written), { severity, options: items === undefined ? [] : items.slice(1).map(data) });
    }
    return { rules, defaultSeverity: 'error' };
  });
}

/**
 * Oxlint's `--rules --format json`: every rule it has, `[{ scope, value, fix, docs_url }]`. Its links and whether it
 * fixes are the rules' words for the panel; it has no descriptions, so a rule's title is its id.
 */
export function parseOxlintRules(input: unknown): ToolOutputResult<ReadonlyMap<string, ToolRuleMeta>> {
  return attempt('Oxlint rules', () => {
    const described = new Map<string, ToolRuleMeta>();
    for (const item of arrayOf(input, 'The rules')) {
      const rule = recordOf(item, 'A rule');
      const ruleId = oxlintRuleId(`${text(rule['scope'])}/${text(rule['value'])}`);
      const fix = optionalText(rule['fix']) ?? 'none';
      const docsUrl = webLink(rule['docs_url']);
      // `fixable_fix`, `conditional_fix` and the like: the rule fixes code; `none`, `pending` and suggestions only do not.
      described.set(ruleId, { ...(docsUrl === undefined ? {} : { docsUrl }), fixable: /(^|_)fix($|_)/.test(fix) && !fix.startsWith('pending') });
    }
    return described;
  });
}

// ----- Stylelint -----

function stylelintSeverityOf(input: unknown): LintFindingSeverity {
  if (input === 'error') {
    return 'error';
  }
  if (input === 'warning') {
    return 'warning';
  }
  throw new Error('A warning is an error or a warning');
}

/** Stylelint ends each message with ` (rule-name)`; the panel shows the rule beside it already. */
function stylelintMessage(textValue: string, rule: string): string {
  const suffix = ` (${rule})`;
  return textValue.endsWith(suffix) ? textValue.slice(0, -suffix.length) : textValue;
}

/** Stylelint's `--formatter json`: a list of `{ source, warnings: [{ line, column, rule, severity, text, url?, fix? }] }`. */
export function parseStylelintReport(input: unknown, roots: readonly string[]): ToolOutputResult<ToolReport> {
  return attempt('Stylelint report', () => {
    const results = arrayOf(input, 'The report');
    const rulesMeta = new Map<string, ToolRuleMeta>();
    const findings: LintFinding[] = [];
    let fileCount = 0;
    for (const entry of results) {
      const result = recordOf(entry, 'A result');
      const source = optionalText(result['source']);
      const file = source === undefined ? undefined : projectRelativeFile(source, roots);
      if (file !== undefined && lintGeneratedFile(file)) {
        continue; // Generated, never the person's code, whatever the project's config lints (lintGenerated.ts).
      }
      fileCount += 1;
      for (const item of arrayOf(result['warnings'] ?? [], 'warnings')) {
        const warning = recordOf(item, 'A warning');
        const rule = text(warning['rule']);
        const docsUrl = webLink(warning['url']);
        const fixable = toRecord(warning['fix']) !== undefined;
        if (!rulesMeta.has(rule)) {
          rulesMeta.set(rule, { ...(docsUrl === undefined ? {} : { docsUrl }), fixable });
        }
        findings.push(
          findingOf({
            ...withPlace(
              {
                tool: 'stylelint',
                ruleId: rule,
                severity: stylelintSeverityOf(warning['severity']),
                message: stylelintMessage(text(warning['text']), rule),
                fixable,
              },
              file,
              { line: warning['line'], column: warning['column'], endLine: warning['endLine'], endColumn: warning['endColumn'] },
            ),
            ...(docsUrl === undefined ? {} : { docsUrl }),
          }),
        );
      }
      // An option a rule refuses is the config's fault, not the file's: one finding, at no line.
      for (const item of arrayOf(result['invalidOptionWarnings'] ?? [], 'invalidOptionWarnings')) {
        const warning = recordOf(item, 'An invalid option');
        findings.push(findingOf({ tool: 'stylelint', ruleId: 'invalid-option', severity: 'error', message: text(warning['text']), fixable: false }));
      }
    }
    return { findings, fileCount, rulesMeta };
  });
}

/** Stylelint's `--print-config <file>`: `{ defaultSeverity?, rules: { id: value } }`. */
export function parseStylelintPrintConfig(input: unknown): ToolOutputResult<ToolEffectiveConfig> {
  return attempt('Stylelint config', () => {
    const config = recordOf(input, 'The config');
    const declared = config['defaultSeverity'];
    const defaultSeverity: LintFindingSeverity = declared === 'warning' ? 'warning' : 'error';
    const rules = new Map<string, ToolRuleSetting>();
    for (const [ruleId, value] of Object.entries(toRecord(config['rules']) ?? {})) {
      const setting: StylelintSetting | undefined = stylelintSetting(value, defaultSeverity);
      if (setting !== undefined) {
        rules.set(ruleId, setting);
      }
    }
    return { rules, defaultSeverity };
  });
}

// ----- Lighthouse CI -----

/**
 * A Lighthouse report (`.lighthouseci/lhr-*.json`): each audit's title and description, and the category whose
 * `auditRefs` list it with the weight Lighthouse gives it there. The first category that lists an audit wins.
 */
export function parseLighthouseReport(input: unknown): ToolOutputResult<ReadonlyMap<string, LighthouseAuditMeta>> {
  return attempt('Lighthouse report', () => {
    const report = recordOf(input, 'The report');
    const placed = new Map<string, { readonly category: string; readonly weight: number }>();
    for (const [categoryId, value] of Object.entries(toRecord(report['categories']) ?? {})) {
      const category = toRecord(value) ?? {};
      for (const reference of toArray(category['auditRefs']) ?? []) {
        const entry = toRecord(reference) ?? {};
        const auditId = optionalText(entry['id']);
        const weight = entry['weight'];
        if (auditId !== undefined && !placed.has(auditId)) {
          placed.set(auditId, { category: categoryId, weight: typeof weight === 'number' && Number.isFinite(weight) ? weight : 0 });
        }
      }
    }
    const audits = new Map<string, LighthouseAuditMeta>();
    for (const [auditId, value] of Object.entries(recordOf(report['audits'], 'audits'))) {
      const audit = recordOf(value, 'An audit');
      const description = optionalText(audit['description']);
      const place = placed.get(auditId);
      audits.set(auditId, {
        title: optionalText(audit['title']) ?? auditId,
        ...(description === undefined ? {} : { description }),
        ...(place === undefined ? {} : { category: place.category, weight: place.weight }),
      });
    }
    for (const [categoryId, value] of Object.entries(toRecord(report['categories']) ?? {})) {
      const category = toRecord(value) ?? {};
      const title = optionalText(category['title']) ?? categoryId;
      const description = optionalText(category['description']);
      audits.set(`categories:${categoryId}`, { title, ...(description === undefined ? {} : { description }), category: categoryId });
    }
    return audits;
  });
}

/** The failing element a report names for an audit, from its first `details.items[].node`. */
export function lighthouseNodeOf(report: unknown, auditId: string): { readonly selector?: string; readonly snippet?: string } {
  const audit = toRecord(toRecord(toRecord(report)?.['audits'])?.[auditId]);
  for (const item of toArray(toRecord(audit?.['details'])?.['items']) ?? []) {
    const node = toRecord(toRecord(item)?.['node']);
    if (node !== undefined) {
      const selector = typeof node['selector'] === 'string' ? node['selector'] : undefined;
      const snippet = typeof node['snippet'] === 'string' ? node['snippet'] : undefined;
      return { ...(selector === undefined ? {} : { selector }), ...(snippet === undefined ? {} : { snippet }) };
    }
  }
  return {};
}

function measuredText(result: Record<string, unknown>): string | undefined {
  const operator = optionalText(result['operator']);
  const expected = result['expected'];
  const actual = result['actual'];
  if (operator === undefined || (typeof expected !== 'number' && typeof expected !== 'string')) {
    return undefined;
  }
  const found = typeof actual === 'number' || typeof actual === 'string' ? `, found ${String(actual)}` : '';
  return `expected ${operator} ${String(expected)}${found}`;
}

/**
 * `.lighthouseci/assertion-results.json`: a list of `{ url, auditId, level, passed, auditTitle?, auditDocumentationLink?,
 * message?, operator, expected, actual }`. Only failed assertions become findings. `meta` and `nodes` come from the
 * reports beside it (what Lighthouse calls the audit and which element failed).
 */
export function parseLighthouseAssertions(
  input: unknown,
  meta: ReadonlyMap<string, LighthouseAuditMeta>,
  nodes: (auditId: string, page: string | undefined) => { readonly selector?: string; readonly snippet?: string },
): ToolOutputResult<ToolReport> {
  return attempt('Lighthouse CI assertions', () => {
    const results = arrayOf(input, 'The assertion results');
    const findings: LintFinding[] = [];
    const pages = new Set<string>();
    for (const entry of results) {
      const result = recordOf(entry, 'An assertion result');
      const page = optionalText(result['url']);
      if (page !== undefined) {
        pages.add(page);
      }
      if (result['passed'] === true) {
        continue;
      }
      const severity = lighthouseSeverity(result['level']);
      if (severity === undefined || severity === 'off') {
        throw new Error('A failed assertion is at level warn or error');
      }
      findings.push(lighthouseFinding(result, severity, page, meta, nodes));
    }
    return { findings, fileCount: pages.size, rulesMeta: new Map() };
  });
}

function lighthouseFinding(
  result: Record<string, unknown>,
  severity: LintFindingSeverity,
  page: string | undefined,
  meta: ReadonlyMap<string, LighthouseAuditMeta>,
  nodes: (auditId: string, page: string | undefined) => { readonly selector?: string; readonly snippet?: string },
): LintFinding {
  const auditId = optionalText(result['auditId']) ?? text(result['name']);
  const property = optionalText(result['auditProperty']);
  // `categories:performance` is written `auditId: "categories", auditProperty: "performance"`.
  const ruleId = auditId === 'categories' && property !== undefined ? `categories:${property}` : auditId;
  const known = meta.get(ruleId);
  const title = optionalText(result['auditTitle']) ?? known?.title;
  const message = optionalText(result['message']) ?? title ?? ruleId;
  const docsUrl = webLink(result['auditDocumentationLink']);
  const measured = measuredText(result);
  const node = nodes(ruleId, page);
  const tool: LintTool = 'lighthouse';
  return findingOf({
    tool,
    ruleId,
    severity,
    message,
    fixable: false,
    ...(page === undefined ? {} : { page }),
    ...(node.selector === undefined ? {} : { selector: node.selector }),
    ...(node.snippet === undefined ? {} : { snippet: node.snippet }),
    ...(measured === undefined ? {} : { measured }),
    ...(docsUrl === undefined ? {} : { docsUrl }),
    ...(known?.category === undefined ? {} : { lighthouseCategory: known.category }),
    ...(title === undefined ? {} : { title }),
  });
}

/**
 * A Lighthouse CI config read as data (lighthouserc.json / .yml, or a JS config's exported value): the assertions
 * under `ci.assert.assertions`, each `"off"` or `[level, options?]`. A preset (`ci.assert.preset`) is named but its
 * assertions are Lighthouse CI's own, so only the ones written out are listed.
 */
export function parseLighthouseAssertionsConfig(input: unknown): ToolOutputResult<ToolEffectiveConfig & { readonly preset?: string }> {
  return attempt('Lighthouse CI config', () => {
    const config = toRecord(input) ?? {};
    const assert = toRecord(toRecord(config['ci'])?.['assert']) ?? {};
    const preset = optionalText(assert['preset']);
    const rules = new Map<string, ToolRuleSetting>();
    for (const [auditId, value] of Object.entries(toRecord(assert['assertions']) ?? {})) {
      const items = toArray(value);
      const severity = lighthouseSeverity(items === undefined ? value : items[0]);
      if (severity === undefined) {
        throw new Error(`${auditId} has no level Lighthouse CI reads`);
      }
      rules.set(auditId, { severity, options: items === undefined ? [] : items.slice(1).map(data) });
    }
    return { rules, defaultSeverity: 'error', ...(preset === undefined ? {} : { preset }) };
  });
}
