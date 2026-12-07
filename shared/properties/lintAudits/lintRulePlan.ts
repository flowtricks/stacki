// What a lint-audits operation writes, decided without touching a file (docs/lint-audits.md, "Changing audits"). The
// main process reads the project into a LintConfigModel, this plans the change as key edits of data configs and the
// full text of Stacki's own include files, and the main process turns those into text through the in-place JSON and
// YAML editors, shows them as a dry run, and writes them as one undoable step.
//
// The rules of the plan:
// - A rule set in a JSON or YAML config (or package.json's key) is edited where it is, key by key; nothing else in
//   that file changes.
// - A rule set in a config written as code, or by a preset it loads, is never rewritten (`set-in-code`).
// - A rule the project does not set yet goes into Stacki's include file (always for ESLint flat configs, Stylelint and a
//   Lighthouse CI config written as code), or into a Lighthouse CI or legacy ESLint data config in place.
// - A recommended rule the project already sets, at any severity, is skipped and reported `already-set`: never replaced.
import { data, type Data, type DataRecord } from '../../core/boundary';
import { toArray, toRecord } from '../../core/record';
import { err, ok, type Result } from '../../core/result';
import type {
  LintDataFormat,
  LintError,
  LintFindingSeverity,
  LintOperation,
  LintSeverity,
  LintSeverityChoices,
  LintSkipped,
  LintTool,
} from './lintAuditsTypes';
import { eslintSeverity, eslintSeverityText, lighthouseSeverity, lighthouseSeverityText, lintRulePlugin, stylelintSetting } from './lintRuleFacts';
import { LINT_GENERATED_GLOBS } from './lintGenerated';
import { recommendedAudit, recommendedFor, type RecommendedAudit } from './lintRecommended';
import type { ToolRuleSetting } from './lintToolOutput';

/** The project's config for one tool, as main read it. */
export type LintConfigFile =
  { readonly form: 'data'; readonly file: string; readonly format: LintDataFormat; readonly data: unknown } | { readonly form: 'code'; readonly file: string };

/** Stacki's include file for one tool: its path, what it holds now, and whether the project's config reads it. */
export interface LintManagedFile {
  readonly file: string;
  /** The parsed include, or undefined when it does not exist yet. */
  readonly data: unknown;
  readonly referenced: boolean;
}

export interface LintConfigModel {
  readonly tool: LintTool;
  readonly config: LintConfigFile | undefined;
  /** ESLint only: which config system the project uses. A legacy `.eslintrc.*` has no include file. */
  readonly eslintSystem: 'flat' | 'eslintrc';
  readonly managed: LintManagedFile | undefined;
  /** Every rule the tool runs, from the tool itself (`--print-config`) or, for Lighthouse CI, the config's data. */
  readonly effective: ReadonlyMap<string, ToolRuleSetting>;
  readonly stylelintDefaultSeverity: 'error' | 'warning';
  /** ESLint plugin prefixes the project's own config loads (from the effective config). */
  readonly eslintPlugins: ReadonlySet<string>;
}

/** One key edit of a data config: set a value, or take the key out. */
export type LintDataEdit =
  { readonly path: readonly (string | number)[]; readonly value: Data } | { readonly path: readonly (string | number)[]; readonly remove: true };

/** One file a plan writes. */
export type LintFilePlan =
  | {
      readonly kind: 'data';
      readonly file: string;
      readonly format: LintDataFormat;
      /** For package.json: the key the tool's config sits under (`eslintConfig`, `stylelint`). */
      readonly prefix: readonly string[];
      readonly edits: readonly LintDataEdit[];
    }
  /** A whole file Stacki owns (an include, its loader, or a new config), written as this text. */
  | { readonly kind: 'text'; readonly file: string; readonly text: string };

export interface LintRulePlan {
  readonly files: readonly LintFilePlan[];
  readonly skipped: readonly LintSkipped[];
  /** The include file is written but the project's config does not read it yet: the plan carries a wiring step. */
  readonly needsWiring: boolean;
}

/** Names of the files Stacki manages beside a tool's config, and the config it creates when there is none. */
export const LINT_MANAGED_FILES = {
  eslint: { include: 'eslint.stacki.json', loader: 'eslint.stacki.mjs', created: 'eslint.config.mjs' },
  stylelint: { include: 'stylelint.stacki.json', created: '.stylelintrc.json' },
  lighthouse: { include: 'lighthouserc.stacki.json', created: 'lighthouserc.json' },
} as const;

/** Where a tool's rules sit inside its config object. */
export function rulesPath(tool: LintTool): readonly string[] {
  return tool === 'lighthouse' ? ['ci', 'assert', 'assertions'] : ['rules'];
}

/** The key package.json keeps a tool's config under, when it does. */
export function packageJsonKey(tool: LintTool): string | undefined {
  switch (tool) {
    case 'eslint':
      return 'eslintConfig';
    case 'stylelint':
      return 'stylelint';
    case 'lighthouse':
      return undefined;
    default: {
      const exhaustive: never = tool;
      return exhaustive;
    }
  }
}

/** The config object behind a data config: package.json's key, or the whole file. */
function dataObject(config: Extract<LintConfigFile, { form: 'data' }>, tool: LintTool): Record<string, unknown> {
  const whole = toRecord(config.data) ?? {};
  const key = packageJsonKey(tool);
  return config.format === 'package-json' && key !== undefined ? (toRecord(whole[key]) ?? {}) : whole;
}

function rulesOf(container: unknown, tool: LintTool): Record<string, unknown> {
  let node: unknown = container;
  for (const key of rulesPath(tool)) {
    node = toRecord(node)?.[key];
  }
  return toRecord(node) ?? {};
}

/** The value one rule is written as in a tool's config. */
export function ruleEntry(tool: LintTool, severity: LintSeverity, options: readonly Data[], stylelintDefault: 'error' | 'warning'): Data {
  switch (tool) {
    case 'eslint':
      return options.length === 0 ? eslintSeverityText(severity) : [eslintSeverityText(severity), ...options];
    case 'lighthouse': {
      const text = lighthouseSeverityText(severity);
      const first = options[0];
      return severity === 'off' ? 'off' : first === undefined ? [text] : [text, first];
    }
    case 'stylelint': {
      if (severity === 'off') {
        // eslint-disable-next-line stacki/no-null -- Stylelint turns a rule off with JSON null
        return null;
      }
      const primary = options[0] ?? true;
      const secondary = toRecord(options[1]);
      const rest: Record<string, Data> = {};
      for (const [key, value] of Object.entries(secondary ?? {})) {
        if (key !== 'severity') {
          rest[key] = data(value);
        }
      }
      // The default severity needs no key; anything else says it, so the entry reads the same everywhere it is copied.
      const written: DataRecord = severity === stylelintDefault ? rest : { ...rest, severity };
      return Object.keys(written).length === 0 ? primary : [primary, written];
    }
    default: {
      const exhaustive: never = tool;
      return exhaustive;
    }
  }
}

type Placement =
  | { readonly kind: 'data'; readonly config: Extract<LintConfigFile, { form: 'data' }> }
  | { readonly kind: 'stacki'; readonly file: string }
  | { readonly kind: 'code'; readonly file: string }
  | { readonly kind: 'none' };

/** Where a rule the project sets is written. */
export function placementOf(model: LintConfigModel, ruleId: string): Placement {
  if (model.managed !== undefined && Object.hasOwn(rulesOf(model.managed.data, model.tool), ruleId)) {
    return { kind: 'stacki', file: model.managed.file };
  }
  const config = model.config;
  if (config !== undefined && config.form === 'data' && Object.hasOwn(rulesOf(dataObject(config, model.tool), model.tool), ruleId)) {
    return { kind: 'data', config };
  }
  if (model.effective.has(ruleId)) {
    return { kind: 'code', file: config?.file ?? '' };
  }
  return { kind: 'none' };
}

/** Where a new rule goes: the include file, a data config in place, or nowhere this project supports. */
type Target = { readonly kind: 'data'; readonly config: Extract<LintConfigFile, { form: 'data' }> } | { readonly kind: 'stacki' };

function targetFor(model: LintConfigModel, ruleId: string): Result<Target, LintError> {
  const config = model.config;
  switch (model.tool) {
    case 'eslint': {
      if (model.eslintSystem === 'flat') {
        return ok({ kind: 'stacki' });
      }
      // A legacy .eslintrc has no include file: a rule goes in place, and only when its plugin is loaded already.
      if (config === undefined || config.form === 'code') {
        return err({ code: 'unsupported', detail: config?.file ?? '.eslintrc' });
      }
      const plugin = lintRulePlugin('eslint', ruleId);
      if (plugin !== undefined && !model.eslintPlugins.has(plugin)) {
        return err({ code: 'unsupported', detail: plugin });
      }
      return ok({ kind: 'data', config });
    }
    case 'stylelint':
      return ok({ kind: 'stacki' });
    case 'lighthouse':
      return config !== undefined && config.form === 'data' ? ok({ kind: 'data', config }) : ok({ kind: 'stacki' });
    default: {
      const exhaustive: never = model.tool;
      return exhaustive;
    }
  }
}

interface NewRule {
  readonly ruleId: string;
  readonly severity: LintSeverity;
  readonly options: readonly Data[];
  readonly stylelintPlugins: readonly string[];
}

/** The severity an `add-recommended` writes for one entry: the person's choice when there is one, else `recommended`. */
export function chosenSeverity(choices: LintSeverityChoices | undefined, id: string, recommended: LintFindingSeverity): LintFindingSeverity {
  // Own keys only: a recommended id such as `constructor` must never read a value off Object's prototype.
  return choices !== undefined && Object.hasOwn(choices, id) ? (choices[id] ?? recommended) : recommended;
}

/** Plans one operation (not `install`, which writes no config). */
export function planRuleOperation(
  model: LintConfigModel,
  operation: Exclude<LintOperation, { kind: 'install' | 'set-build-gate' }>,
): Result<LintRulePlan, LintError> {
  if (operation.tool !== model.tool) {
    return err({ code: 'unsupported', detail: operation.tool });
  }
  switch (operation.kind) {
    case 'add-recommended': {
      const entries: RecommendedAudit[] = [];
      for (const id of operation.ids) {
        const entry = recommendedAudit(id);
        if (entry === undefined || entry.tool !== model.tool) {
          return err({ code: 'unknown-recommended', detail: id });
        }
        entries.push(entry);
      }
      return planAdds(
        model,
        entries.map((entry) => ({
          ruleId: entry.ruleId,
          severity: chosenSeverity(operation.severities, entry.id, entry.severity),
          options: entry.options,
          stylelintPlugins: entry.stylelintPlugins,
        })),
      );
    }
    case 'add-rule':
      return planAdds(model, [{ ruleId: operation.ruleId, severity: operation.severity, options: operation.options, stylelintPlugins: [] }]);
    case 'set-severity':
      return planEdit(model, operation.ruleId, (current) => ({ severity: operation.severity, options: current.options }));
    case 'set-options':
      return planEdit(model, operation.ruleId, (current) => ({ severity: current.severity, options: operation.options }));
    case 'remove-rule':
      return planEdit(model, operation.ruleId, undefined);
    default: {
      const exhaustive: never = operation;
      return exhaustive;
    }
  }
}

function planAdds(model: LintConfigModel, rules: readonly NewRule[]): Result<LintRulePlan, LintError> {
  const skipped: LintSkipped[] = [];
  const toStacki: NewRule[] = [];
  const toData: { readonly config: Extract<LintConfigFile, { form: 'data' }>; readonly rule: NewRule }[] = [];
  for (const rule of rules) {
    const current = model.effective.get(rule.ruleId);
    if (current !== undefined || placementOf(model, rule.ruleId).kind !== 'none') {
      skipped.push({ ruleId: rule.ruleId, reason: 'already-set', severity: current?.severity ?? 'off' });
      continue;
    }
    const target = targetFor(model, rule.ruleId);
    if (!target.ok) {
      return target;
    }
    if (target.value.kind === 'stacki') {
      toStacki.push(rule);
    } else {
      toData.push({ config: target.value.config, rule });
    }
  }
  const files: LintFilePlan[] = [];
  const firstData = toData[0];
  if (firstData !== undefined) {
    files.push(
      dataPlan(
        model,
        firstData.config,
        toData.map(({ rule }) => ({ path: [...rulesPath(model.tool), rule.ruleId], value: entryOf(model, rule) })),
      ),
    );
  }
  if (toStacki.length > 0) {
    files.push(...stackiPlans(model, (rules) => addRules(model, rules, toStacki)));
  }
  return ok({ files, skipped, needsWiring: toStacki.length > 0 && needsWiring(model) });
}

function entryOf(model: LintConfigModel, rule: Pick<NewRule, 'severity' | 'options'>): Data {
  return ruleEntry(model.tool, rule.severity, rule.options, model.stylelintDefaultSeverity);
}

function dataPlan(model: LintConfigModel, config: Extract<LintConfigFile, { form: 'data' }>, edits: readonly LintDataEdit[]): LintFilePlan {
  const key = packageJsonKey(model.tool);
  return { kind: 'data', file: config.file, format: config.format, prefix: config.format === 'package-json' && key !== undefined ? [key] : [], edits };
}

function needsWiring(model: LintConfigModel): boolean {
  // With no config at all, Stacki creates one that reads the include, so nothing needs wiring.
  if (model.config === undefined) {
    return false;
  }
  return model.managed === undefined || !model.managed.referenced;
}

/** The include file's object after `change`, starting from what it holds now. */
function includeAfter(model: LintConfigModel, change: (rules: Readonly<Record<string, Data>>) => Readonly<Record<string, Data>>): DataRecord {
  const current = toRecord(model.managed?.data) ?? {};
  const before: Readonly<Record<string, Data>> = Object.fromEntries(
    Object.entries(rulesOf(current, model.tool)).map(([ruleId, value]) => [ruleId, data(value)]),
  );
  const rules = change(before);
  switch (model.tool) {
    case 'eslint':
      return { rules };
    case 'stylelint': {
      const plugins = new Set((toArray(current['plugins']) ?? []).filter((name): name is string => typeof name === 'string'));
      for (const ruleId of Object.keys(rules)) {
        for (const plugin of stylelintPluginsFor(ruleId)) {
          plugins.add(plugin);
        }
      }
      // Generated folders are never linted (lintGenerated.ts); globs the person added to Stacki's file are kept.
      const ignored = (toArray(current['ignoreFiles']) ?? []).filter((glob): glob is string => typeof glob === 'string');
      const ignoreFiles = [...LINT_GENERATED_GLOBS, ...ignored.filter((glob) => !LINT_GENERATED_GLOBS.includes(glob))];
      return {
        ...(plugins.size === 0 ? {} : { plugins: [...plugins].sort() }),
        ignoreFiles,
        // .astro, .html and .vue files keep their CSS in <style> blocks; postcss-html reads them.
        overrides: [{ files: ['**/*.astro', '**/*.html'], customSyntax: 'postcss-html' }],
        rules,
      };
    }
    case 'lighthouse':
      return { ci: { assert: { assertions: rules } } };
    default: {
      const exhaustive: never = model.tool;
      return exhaustive;
    }
  }
}

/** The Stylelint plugin a recommended rule needs (only the recommended ones are known to Stacki by package). */
function stylelintPluginsFor(ruleId: string): readonly string[] {
  return ruleId === 'scale-unlimited/declaration-strict-value' ? ['stylelint-declaration-strict-value'] : [];
}

function addRules(model: LintConfigModel, rules: Readonly<Record<string, Data>>, added: readonly NewRule[]): Readonly<Record<string, Data>> {
  return { ...rules, ...Object.fromEntries(added.map((rule) => [rule.ruleId, entryOf(model, rule)])) };
}

/**
 * Stacki's own files (the include and, for ESLint, its loader) as this version writes them for the rules they hold now;
 * none when Stacki keeps no file for the tool or the project has no config of its own. A file on disk that differs was
 * written by an older Stacki (or edited by hand) and is offered an update (the `needs-update` setup state).
 */
export function stackiFilesNow(model: LintConfigModel): readonly { readonly file: string; readonly text: string }[] {
  if (model.managed === undefined || model.config === undefined || model.tool === 'lighthouse') {
    return [];
  }
  return stackiPlans(model, (rules) => rules).flatMap((plan) => (plan.kind === 'text' ? [{ file: plan.file, text: plan.text }] : []));
}

/** The include file, its ESLint loader, and the config Stacki creates when the project has none. */
function stackiPlans(model: LintConfigModel, change: (rules: Readonly<Record<string, Data>>) => Readonly<Record<string, Data>>): readonly LintFilePlan[] {
  const names = LINT_MANAGED_FILES[model.tool];
  const include = model.managed?.file ?? names.include;
  const after = includeAfter(model, change);
  const plans: LintFilePlan[] = [{ kind: 'text', file: include, text: `${JSON.stringify(after, undefined, 2)}\n` }];
  const directory = include.includes('/') ? include.slice(0, include.lastIndexOf('/') + 1) : '';
  if (model.tool === 'eslint') {
    plans.push({ kind: 'text', file: `${directory}${LINT_MANAGED_FILES.eslint.loader}`, text: eslintLoaderText(rulesOf(after, 'eslint')) });
  }
  if (model.config === undefined) {
    plans.push(createdConfig(model.tool, after));
  }
  return plans;
}

function createdConfig(tool: LintTool, include: DataRecord): LintFilePlan {
  switch (tool) {
    case 'eslint':
      return {
        kind: 'text',
        file: LINT_MANAGED_FILES.eslint.created,
        text: `import stackiAudits from './${LINT_MANAGED_FILES.eslint.loader}';\n\nexport default [...stackiAudits];\n`,
      };
    case 'stylelint':
      return {
        kind: 'text',
        file: LINT_MANAGED_FILES.stylelint.created,
        text: `${JSON.stringify({ extends: [`./${LINT_MANAGED_FILES.stylelint.include}`] }, undefined, 2)}\n`,
      };
    case 'lighthouse':
      return { kind: 'text', file: LINT_MANAGED_FILES.lighthouse.created, text: `${JSON.stringify(include, undefined, 2)}\n` };
    default: {
      const exhaustive: never = tool;
      return exhaustive;
    }
  }
}

/** The npm package of an ESLint plugin prefix, by ESLint's naming convention (`astro` → `eslint-plugin-astro`). */
export function eslintPluginPackage(prefix: string): string {
  if (prefix.startsWith('@')) {
    const slash = prefix.indexOf('/');
    return slash < 0 ? `${prefix}/eslint-plugin` : `${prefix.slice(0, slash)}/eslint-plugin-${prefix.slice(slash + 1)}`;
  }
  return `eslint-plugin-${prefix}`;
}

function identifierFor(prefix: string): string {
  const words = prefix
    .replace(/^@/, '')
    .split(/[^A-Za-z0-9]+/)
    .filter((word) => word.length > 0);
  const joined = words.map((word, index) => (index === 0 ? word : `${word.charAt(0).toUpperCase()}${word.slice(1)}`)).join('');
  return `plugin${joined.charAt(0).toUpperCase()}${joined.slice(1)}`;
}

/**
 * The loader ESLint reads (`eslint.stacki.mjs`): it imports each plugin the include's rules name, registers them, and
 * applies the rules in eslint.stacki.json. The rules themselves stay in the JSON file, which is all Stacki edits; the
 * loader changes only when the set of plugins does. It also makes an ordinary TypeScript Astro project read without a
 * single parse error:
 *
 * - Generated and vendored folders are ignored (lintGenerated.ts), as a global `ignores` entry, which ESLint merges with
 *   any the project's own config has: Astro's `.astro/*.d.ts` types, `dist/`, Stacki's `.stacki/` canvas pages.
 * - eslint-plugin-astro's `configs.base` is spread so .astro files are parsed even when the project's own config never
 *   set that up: for an `astro/` rule, and for a recommended entry that reads .astro templates with a core rule (No
 *   placeholder text or images), whose install brought the plugin. The plugin finds the project's TypeScript parser by
 *   itself, so a frontmatter's `interface Props` parses.
 * - `.ts`, `.tsx`, `.mts` and `.cts` files use @typescript-eslint/parser. It is imported only if the project has it, so a
 *   JavaScript-only project, or one set up before the parser was recommended, still loads; syntax only, no `project`
 *   (type-aware linting needs a tsconfig and is the project's own choice).
 */
export function eslintLoaderText(rules: Readonly<Record<string, unknown>>): string {
  const named = Object.keys(rules).map((ruleId) => lintRulePlugin('eslint', ruleId));
  const parsesAstro = Object.entries(rules).some(([ruleId, entry]) => readsAstro(ruleId, entry));
  const prefixes = [...new Set([...named, ...(parsesAstro ? ['astro'] : [])].filter((prefix): prefix is string => prefix !== undefined))].sort();
  const imports = prefixes.map((prefix) => `import ${identifierFor(prefix)} from '${eslintPluginPackage(prefix)}';`);
  const plugins = prefixes.map((prefix) => `${JSON.stringify(prefix)}: ${identifierFor(prefix)}`);
  const base = prefixes.includes('astro') ? `  ...${identifierFor('astro')}.configs.base,\n` : '';
  return [
    '// Written by Stacki: the audits added from its Audits panel. The rules are in eslint.stacki.json; this file only',
    '// loads them, with the plugins they need. Edit the rules there or in the panel.',
    "import { readFileSync } from 'node:fs';",
    ...imports,
    '',
    "const settings = JSON.parse(readFileSync(new URL('./eslint.stacki.json', import.meta.url), 'utf8'));",
    '// TypeScript files are read with the TypeScript parser when the project has it; without it they are left alone.',
    "const typescript = await import('@typescript-eslint/parser').then((module) => module.default ?? module, () => undefined);",
    '',
    'export default [',
    '  // Generated and vendored folders: never code anyone writes by hand.',
    `  { ignores: ${JSON.stringify(LINT_GENERATED_GLOBS)} },`,
    `${base}  ...(typescript === undefined ? [] : [{ files: ['**/*.{ts,tsx,mts,cts}'], languageOptions: { parser: typescript } }]),`,
    `  { ${plugins.length === 0 ? '' : `plugins: { ${plugins.join(', ')} }, `}rules: settings.rules },`,
    '];',
    '',
  ].join('\n');
}

// Whether a core rule's entry is a recommended one that reads .astro templates through eslint-plugin-astro's parser.
function readsAstro(ruleId: string, entry: unknown): boolean {
  const options = toArray(entry)?.slice(1) ?? [];
  return recommendedFor('eslint', ruleId, options)?.needs.includes('eslint-plugin-astro') ?? false;
}

/** Edits one rule the project sets: where it is written, or refused when that is code. `next` undefined removes it. */
function planEdit(model: LintConfigModel, ruleId: string, next: ((current: ToolRuleSetting) => ToolRuleSetting) | undefined): Result<LintRulePlan, LintError> {
  const placement = placementOf(model, ruleId);
  const current = currentSetting(model, placement, ruleId);
  switch (placement.kind) {
    case 'none':
      return err({ code: 'unknown-rule', detail: ruleId });
    case 'code':
      return err({ code: 'set-in-code', detail: placement.file });
    case 'data': {
      const path = [...rulesPath(model.tool), ruleId];
      const edit: LintDataEdit = next === undefined ? { path, remove: true } : { path, value: entryOf(model, next(current)) };
      return ok({ files: [dataPlan(model, placement.config, [edit])], skipped: [], needsWiring: false });
    }
    case 'stacki':
      return ok({
        files: stackiPlans(model, (rules) =>
          next === undefined
            ? Object.fromEntries(Object.entries(rules).filter(([id]) => id !== ruleId))
            : { ...rules, [ruleId]: entryOf(model, next(current)) },
        ),
        skipped: [],
        needsWiring: needsWiring(model),
      });
    default: {
      const exhaustive: never = placement;
      return exhaustive;
    }
  }
}

/** The rule as written where it is: the tool's effective reading when it has one, else what the file holds. */
function currentSetting(model: LintConfigModel, placement: Placement, ruleId: string): ToolRuleSetting {
  const effective = model.effective.get(ruleId);
  if (effective !== undefined) {
    return effective;
  }
  // A rule written in Stacki's include but not read yet (the config is not wired): read it from the include.
  const written = placement.kind === 'stacki' ? rulesOf(model.managed?.data, model.tool)[ruleId] : undefined;
  return writtenSetting(model, written);
}

/** A rule value as the tool's own config spells it, read the way the tool reads it. */
function writtenSetting(model: LintConfigModel, written: unknown): ToolRuleSetting {
  switch (model.tool) {
    case 'stylelint':
      return stylelintSetting(written, model.stylelintDefaultSeverity) ?? { severity: 'off', options: [] };
    case 'eslint':
    case 'lighthouse': {
      const items = toArray(written);
      const read = model.tool === 'eslint' ? eslintSeverity : lighthouseSeverity;
      const severity = read(items === undefined ? written : items[0]) ?? 'off';
      return { severity, options: items === undefined ? [] : items.slice(1).map(data) };
    }
    default: {
      const exhaustive: never = model.tool;
      return exhaustive;
    }
  }
}

/** The rule ids Stacki's include file writes, in its order. */
export function includeRuleIds(model: LintConfigModel): readonly string[] {
  return Object.keys(rulesOf(model.managed?.data, model.tool));
}

/** A rule as Stacki's include file writes it, read the way the tool reads it; undefined when the include does not write it. */
export function includeRuleSetting(model: LintConfigModel, ruleId: string): ToolRuleSetting | undefined {
  const rules = rulesOf(model.managed?.data, model.tool);
  return Object.hasOwn(rules, ruleId) ? writtenSetting(model, rules[ruleId]) : undefined;
}
