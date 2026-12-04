// What a new project created with a formatter gets (docs/formatting.md, "Creating a project"). A template may ship a
// formatter of its own (Lumos ships Prettier and its Astro plugin), read from its files, never assumed by name:
//
//   - the chosen formatter is the template's: it is left as it is (a missing package of the entry is added);
//   - another formatter is chosen: the template's formatter is swapped out (its packages and plugins, its config files,
//     its package.json key and its ignore files), then the chosen one's packages and config are added;
//   - "No formatter": the template's formatter is removed and nothing is added.
//
// Every other dependency (@astrojs/check, typescript…) is never touched. The project's VS Code settings and
// recommendations follow: a default formatter or a recommendation naming a removed formatter's extension names the
// chosen one's, or is dropped for "No formatter". Pure: formatterScaffoldWrite.ts reads and writes the files.

import { assert } from '../../core/assert';
import { err, ok, type Result } from '../../core/result';
import { toRecord } from '../../core/record';
import { FORMATTERS, FORMATTER_IDS, type CreateFormatter, type FormatterId } from './formatterRegistry';

/** What the template holds, as read from its folder. Absent text: the file is not there. */
export interface TemplateFiles {
  readonly manifestSource: string;
  /** The root's names among the formatters' config and ignore files. */
  readonly rootNames: readonly string[];
  readonly vscodeSettings: string | undefined;
  readonly vscodeExtensions: string | undefined;
}

export interface ScaffoldPlan {
  /** package.json's new text, or undefined when nothing in it changes. */
  readonly manifest: string | undefined;
  /** Files to write (new configs, VS Code files), by project-relative name. */
  readonly writes: readonly { readonly name: string; readonly text: string }[];
  /** Root files to remove: the swapped-out formatter's configs and ignore files. */
  readonly deletes: readonly string[];
}

export const VSCODE_SETTINGS = '.vscode/settings.json';
export const VSCODE_EXTENSIONS = '.vscode/extensions.json';

/** Every root name the planner may look at, so the writer checks exactly these. */
export function scaffoldFileNames(): readonly string[] {
  const names = new Set<string>();
  for (const id of FORMATTER_IDS) {
    FORMATTERS[id].configFiles.forEach((name) => names.add(name));
    FORMATTERS[id].ignoreFiles.forEach((name) => names.add(name));
  }
  return [...names];
}

/** The formatters a template ships: any of its packages or plugins in the manifest, or any of its config files. */
export function templateFormatters(manifest: Readonly<Record<string, unknown>>, rootNames: readonly string[]): readonly FormatterId[] {
  const listed = Object.keys({ ...toRecord(manifest['dependencies']), ...toRecord(manifest['devDependencies']) });
  return FORMATTER_IDS.filter((id) => {
    const entry = FORMATTERS[id];
    if (listed.some((name) => ownsPackage(id, name))) {
      return true;
    }
    if (entry.configFiles.some((name) => rootNames.includes(name))) {
      return true;
    }
    return entry.packageJsonKey !== undefined && manifest[entry.packageJsonKey] !== undefined;
  });
}

export function planFormatterScaffold(chosen: CreateFormatter, files: TemplateFiles): Result<ScaffoldPlan, 'manifest-unreadable'> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(files.manifestSource) as unknown;
  } catch {
    return err('manifest-unreadable');
  }
  const original = toRecord(parsed);
  if (original === undefined) {
    return err('manifest-unreadable');
  }
  const shipped = templateFormatters(original, files.rootNames);
  const removed = shipped.filter((id) => id !== chosen);
  let manifest: Record<string, unknown> = { ...original };
  const deletes: string[] = [];
  for (const id of removed) {
    manifest = withScripts(withoutFormatter(manifest, id), id, chosen);
    const entry = FORMATTERS[id];
    deletes.push(...[...entry.configFiles, ...entry.ignoreFiles].filter((name) => files.rootNames.includes(name)));
  }
  const writes: { readonly name: string; readonly text: string }[] = [];
  if (chosen !== 'none') {
    manifest = withPackages(manifest, chosen);
    const configFile = FORMATTERS[chosen].scaffold.configFile;
    if (configFile !== undefined && !configuredAlready(chosen, manifest, files.rootNames)) {
      writes.push(configFile);
    }
  }
  if (removed.length > 0) {
    writes.push(...vscodeWrites(files, removed, chosen));
  }
  const changed = JSON.stringify(manifest) !== JSON.stringify(original);
  const text = changed ? `${JSON.stringify(manifest, undefined, indentOf(files.manifestSource))}${files.manifestSource.endsWith('\n') ? '\n' : ''}` : undefined;
  assert(!deletes.includes('package.json'), 'planFormatterScaffold: the manifest is edited, never deleted');
  assert(
    writes.every((write) => !deletes.includes(write.name)),
    'planFormatterScaffold: a file is written or deleted, not both',
  );
  return ok({ manifest: text, writes, deletes });
}

function ownsPackage(id: FormatterId, name: string): boolean {
  const entry = FORMATTERS[id];
  if (entry.packages.includes(name) || Object.hasOwn(entry.scaffold.devDependencies, name)) {
    return true;
  }
  if (Object.values(entry.pluginExtensions).some((plugin) => plugin.packageName === name)) {
    return true;
  }
  return entry.pluginPrefixes.some((prefix) => name.startsWith(prefix));
}

function withoutFormatter(manifest: Readonly<Record<string, unknown>>, id: FormatterId): Record<string, unknown> {
  const key = FORMATTERS[id].packageJsonKey;
  const next: Record<string, unknown> = Object.fromEntries(Object.entries(manifest).filter(([name]) => name !== key));
  for (const section of ['dependencies', 'devDependencies']) {
    const list = toRecord(manifest[section]);
    if (list !== undefined) {
      next[section] = Object.fromEntries(Object.entries(list).filter(([name]) => !ownsPackage(id, name)));
    }
  }
  assert(key === undefined || next[key] === undefined, 'withoutFormatter: the formatter key is gone');
  return next;
}

/**
 * The template's scripts with each step that runs the swapped-out formatter (`prettier --write .`, `npx prettier -c src`)
 * turned into the chosen formatter's write or check, or dropped for No formatter; a script left with no step is removed.
 * Steps are the parts of a script joined by `&&`; a step that runs anything else, and every other script, is kept.
 */
export function withScripts(manifest: Readonly<Record<string, unknown>>, removed: FormatterId, chosen: CreateFormatter): Record<string, unknown> {
  const scripts = toRecord(manifest['scripts']);
  if (scripts === undefined) {
    return { ...manifest };
  }
  const next: Record<string, unknown> = {};
  for (const [name, value] of Object.entries(scripts)) {
    if (typeof value !== 'string') {
      next[name] = value;
    } else {
      const steps = value.split('&&').map((step) => step.trim());
      const kept = steps.flatMap((step) => replacedStep(step, removed, chosen));
      if (kept.length > 0) {
        next[name] = kept.length === steps.length && kept.every((step, index) => step === steps[index]) ? value : kept.join(' && ');
      }
    }
  }
  assert(Object.keys(next).length <= Object.keys(scripts).length, 'withScripts: scripts are rewritten or removed, never added');
  return { ...manifest, scripts: next };
}

// One step of a script: as it is, the chosen formatter's write or check in its place, or nothing for No formatter.
function replacedStep(step: string, removed: FormatterId, chosen: CreateFormatter): readonly string[] {
  const command = step.replace(/^(npx|bunx|pnpm exec|pnpm dlx|yarn)\s+/, '');
  const script = FORMATTERS[removed].script;
  const runs = script.commands.some((word) => command === word || command.startsWith(`${word} `));
  if (!runs) {
    return [step];
  }
  if (chosen === 'none') {
    return [];
  }
  const words = command.split(/\s+/);
  const check = script.checkFlags.some((flag) => words.includes(flag)) || (script.checkFlags.length === 0 && !words.includes('--write'));
  return [check ? FORMATTERS[chosen].script.check : FORMATTERS[chosen].script.write];
}

// The entry's packages not listed yet, added to devDependencies; one already listed keeps its version.
function withPackages(manifest: Readonly<Record<string, unknown>>, id: FormatterId): Record<string, unknown> {
  const listed = { ...toRecord(manifest['dependencies']), ...toRecord(manifest['devDependencies']) };
  const missing = Object.entries(FORMATTERS[id].scaffold.devDependencies).filter(([name]) => !Object.hasOwn(listed, name));
  if (missing.length === 0) {
    return { ...manifest };
  }
  return { ...manifest, devDependencies: { ...toRecord(manifest['devDependencies']), ...Object.fromEntries(missing) } };
}

function configuredAlready(formatter: FormatterId, manifest: Readonly<Record<string, unknown>>, rootNames: readonly string[]): boolean {
  const entry = FORMATTERS[formatter];
  if (entry.configFiles.some((name) => rootNames.includes(name))) {
    return true;
  }
  return entry.packageJsonKey !== undefined && manifest[entry.packageJsonKey] !== undefined;
}

// The template's VS Code files, pointed at the chosen formatter's extension. A file that is not plain JSON (comments)
// is left as it is rather than rewritten without them.
function vscodeWrites(
  files: TemplateFiles,
  removed: readonly FormatterId[],
  chosen: CreateFormatter,
): readonly { readonly name: string; readonly text: string }[] {
  const writes: { readonly name: string; readonly text: string }[] = [];
  const oldFormatters = new Set(removed.map((id) => FORMATTERS[id].editor.formatterId));
  const oldRecommendations = new Set(removed.flatMap((id) => [FORMATTERS[id].editor.recommendation, FORMATTERS[id].editor.formatterId]));
  const nextFormatter = chosen === 'none' ? undefined : FORMATTERS[chosen].editor.formatterId;
  const nextRecommendation = chosen === 'none' ? undefined : FORMATTERS[chosen].editor.recommendation;
  const settings = files.vscodeSettings === undefined ? undefined : toRecord(strictJson(files.vscodeSettings));
  if (settings !== undefined && files.vscodeSettings !== undefined) {
    const next = withFormatter(settings, oldFormatters, nextFormatter);
    if (JSON.stringify(next) !== JSON.stringify(settings)) {
      writes.push({ name: VSCODE_SETTINGS, text: jsonText(next, files.vscodeSettings) });
    }
  }
  const extensions = files.vscodeExtensions === undefined ? undefined : toRecord(strictJson(files.vscodeExtensions));
  const listed: unknown = extensions?.['recommendations'];
  if (extensions !== undefined && files.vscodeExtensions !== undefined && Array.isArray(listed)) {
    const recommendations: readonly unknown[] = listed;
    const kept = recommendations.filter((name) => !(typeof name === 'string' && oldRecommendations.has(name)));
    const hadOld = kept.length !== recommendations.length;
    const next = hadOld && nextRecommendation !== undefined && !kept.includes(nextRecommendation) ? [...kept, nextRecommendation] : kept;
    if (hadOld) {
      writes.push({ name: VSCODE_EXTENSIONS, text: jsonText({ ...extensions, recommendations: next }, files.vscodeExtensions) });
    }
  }
  return writes;
}

// `editor.defaultFormatter`, at the top and under each `[language]` block, naming a removed extension: the chosen one's,
// or dropped. One level of nesting is what VS Code settings have, so a block is read by the same one-level step.
function withFormatter(settings: Readonly<Record<string, unknown>>, old: ReadonlySet<string>, next: string | undefined): Record<string, unknown> {
  const result = withTopFormatter(settings, old, next);
  for (const [key, value] of Object.entries(result)) {
    const scoped = /^\[.+\]$/.test(key) ? toRecord(value) : undefined;
    if (scoped !== undefined) {
      result[key] = withTopFormatter(scoped, old, next);
    }
  }
  return result;
}

function withTopFormatter(settings: Readonly<Record<string, unknown>>, old: ReadonlySet<string>, next: string | undefined): Record<string, unknown> {
  const value = settings['editor.defaultFormatter'];
  const rest: Record<string, unknown> = Object.fromEntries(Object.entries(settings).filter(([key]) => key !== 'editor.defaultFormatter'));
  if (typeof value !== 'string' || !old.has(value)) {
    return { ...settings };
  }
  return next === undefined ? rest : { ...settings, 'editor.defaultFormatter': next };
}

function strictJson(source: string): unknown {
  try {
    return JSON.parse(source) as unknown;
  } catch {
    return undefined;
  }
}

function jsonText(value: unknown, source: string): string {
  return `${JSON.stringify(value, undefined, indentOf(source))}${source.endsWith('\n') ? '\n' : ''}`;
}

// The indentation a JSON file already uses (two spaces when it has none), so the file keeps its own style.
function indentOf(source: string): string | number {
  const line = /\n([ \t]+)"/.exec(source);
  return line?.[1] ?? 2;
}
