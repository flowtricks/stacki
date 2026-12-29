// One package change, planned from the project's files before anything runs ("Review changes"): what the package
// manager will be asked, the exact command, package.json as it will read, astro.config when an integration is
// switched on (through the shared config engine, or "Set in code" with the lines to add when the config cannot be
// safely extended), whether a major version is involved, whether earlier work will be saved first, and, for a
// removal, where the package is still used. A start recomputes the plan and runs only when it is the same one the
// person was shown (its digest), on the same package.json and lockfile (the revision).
import { createHash } from 'node:crypto';
import * as path from 'node:path';
import { assert } from '../../../shared/core/assert';
import { toDigest, type Digest } from '../../../shared/core/brand';
import { err, ok, type Result } from '../../../shared/core/result';
import type { PackageManager } from '../../../shared/properties/packageManager';
import { PACKAGES_LIMITS } from '../../../shared/properties/packages/packagesLimits';
import { knownIntegration } from '../../../shared/properties/packages/packageGlossary';
import type {
  PackageChange,
  PackagesError,
  PackagesPlan,
  PackageSection,
  PackageUpdate,
  ScriptsChoice,
} from '../../../shared/properties/packages/packagesContract';
import { parseVersion, updateKindOf } from '../../../shared/properties/packages/semver';
import { previewOf, type ChangePreview } from '../../../shared/properties/siteSettings/changePreview';
import { addIntegration, quoted, styleOf } from '../astroConfig/configEdit';
import { readSiteConfig } from '../siteSettings/siteSettingsState';
import { TEXT_STEP_LIMITS, type TextChange } from '../changeSteps/textSteps';
import { bunUpdateStyle, bunWritesExact } from './bunProject';
import { companionOf } from './companionEdits';
import { predictedManifest, type ManifestWriter, type VersionPrefix } from './manifestPreview';
import { commandText, installTarget, type ManagerAction } from './packageCommands';
import { commandFor, type InstallerContext } from './packageInstaller';
import { pnpmUpdateStyle } from './pnpmProject';
import type { ProjectRead } from './projectPackages';

export interface PlannedChange {
  readonly plan: PackagesPlan;
  /** The manager's commands, in order: one, or for "Update all" one per package.json section and version style. */
  readonly actions: readonly ManagerAction[];
  /**
   * The project's own files that change with the packages, written after the install: astro.config when an integration
   * is switched on, and what a new version needs (companionEdits.ts). Put back, undone and redone with the packages.
   */
  readonly edits: readonly TextChange[];
  readonly scripts: ScriptsChoice;
  /** package.json as the review shows it after the change, whole. */
  readonly reviewedManifest: string | undefined;
}

function digestOf(value: unknown): Digest {
  return toDigest(createHash('sha256').update(JSON.stringify(value)).digest('hex'));
}

function sectionOf(read: ProjectRead, name: string): PackageSection | undefined {
  if (read.manifest.kind !== 'read') {
    return undefined;
  }
  if (read.manifest.value.dependencies.has(name)) {
    return 'dependencies';
  }
  return read.manifest.value.devDependencies.has(name) ? 'devDependencies' : undefined;
}

// The lines a person adds by hand when Stacki will not change astro.config itself.
function integrationSnippet(importName: string, module: string, configText: string | undefined): string {
  const style = styleOf(configText ?? '');
  return [`import ${importName} from ${quoted(module, style)}${style.semicolon}`, '', `// in defineConfig({ … }):`, `integrations: [${importName}()],`].join(
    '\n',
  );
}

function configChange(
  root: string,
  change: Extract<PackageChange, { readonly kind: 'add' }>,
): { readonly kind: PackagesPlan['integration']; readonly config: TextChange | undefined; readonly snippet: string | undefined } {
  if (!change.integration) {
    return { kind: 'none', config: undefined, snippet: undefined };
  }
  const known = knownIntegration(change.name);
  const config = readSiteConfig(root);
  const importName = known?.importName ?? 'integration';
  const snippet = integrationSnippet(importName, change.name, config.configText);
  if (known === undefined || config.configFile === undefined || config.configText === undefined) {
    return { kind: 'code', config: undefined, snippet };
  }
  const written = addIntegration(config.configText, { module: change.name, name: known.importName, site: undefined, needsSite: known.needsSite });
  if (written === undefined) {
    return { kind: 'code', config: undefined, snippet };
  }
  return { kind: 'added', config: { file: config.configFile, before: config.configText, after: written }, snippet: undefined };
}

/** How one listed package is updated: the kind of command, and how package.json's entry reads afterwards. */
interface UpdateWay {
  /** `update`: pnpm's or Bun's own update, which keeps the section and the style. `add`: a command for one of each. */
  readonly by: 'add' | 'update';
  readonly section: PackageSection;
  readonly prefix: VersionPrefix;
}

function updateWay(project: ManagerWay, section: PackageSection, wanted: string, version: string): UpdateWay {
  if (project.manager === 'pnpm' || project.manager === 'bun') {
    const { keeps, style } = project.manager === 'pnpm' ? pnpmUpdateStyle(wanted, version) : bunUpdateStyle(wanted, version, { exact: project.exact });
    return { by: keeps ? 'update' : 'add', section, prefix: style === 'exact' ? '' : style };
  }
  return { by: 'add', section, prefix: parseVersion(wanted) !== undefined ? '' : '^' };
}

/** The manager, and whether the project's settings make it write every version exactly (Bun's `exact`). */
interface ManagerWay {
  readonly manager: PackageManager;
  readonly exact: boolean;
}

function managerWay(read: ProjectRead, homePath: string | undefined): ManagerWay {
  const { manager } = read.manager;
  return { manager, exact: manager === 'bun' && bunWritesExact(read.root, homePath) };
}

/** Whose way of writing package.json the review follows. */
function writerOf(manager: PackageManager, by: 'add' | 'update' | 'remove'): ManifestWriter {
  return manager === 'bun' ? `bun-${by}` : 'sorts';
}

function updateAction(way: UpdateWay, targets: readonly string[]): ManagerAction {
  return way.by === 'update' ? { kind: 'update', targets } : { kind: 'add', targets, section: way.section, exact: way.prefix === '' };
}

/** One "Update all" command: packages updated the same way, with how each entry is written. */
interface UpdateBatch {
  readonly way: UpdateWay;
  readonly updates: readonly { readonly update: PackageUpdate; readonly way: UpdateWay }[];
}

/**
 * Splits "Update all" into commands: npm writes every package of one command into one section with one version
 * style, so a dev dependency or an exact version goes in a command of its own. One `pnpm update` takes them all,
 * except the entries whose style it does not keep; so does one `bun update`. Refused when any package cannot be
 * updated (not listed, not from the public registry, or already at that version).
 */
function updateBatches(read: ProjectRead, updates: readonly PackageUpdate[], homePath: string | undefined): readonly UpdateBatch[] | undefined {
  assert(updates.length >= 2, 'Update all names at least two packages');
  const project = managerWay(read, homePath);
  const batches = new Map<string, { readonly way: UpdateWay; readonly updates: { readonly update: PackageUpdate; readonly way: UpdateWay }[] }>();
  for (const update of updates) {
    const listed = sectionOf(read, update.name);
    const row = read.rows.find((each) => each.name === update.name);
    if (listed === undefined || row === undefined || row.source !== 'registry' || row.installed === update.version) {
      return undefined;
    }
    const way = updateWay(project, listed, row.wanted, update.version);
    const key = way.by === 'update' ? 'update' : `${listed}:${way.prefix}`;
    const batch = batches.get(key) ?? { way, updates: [] };
    batch.updates.push({ update, way });
    batches.set(key, batch);
  }
  const result = [...batches.values()];
  assert(result.reduce((total, batch) => total + batch.updates.length, 0) === updates.length, 'Every update is in one command');
  return result;
}

/** package.json after every update of "Update all", one at a time, as the manager writes each. */
function predictedAfterUpdates(text: string, batches: readonly UpdateBatch[], manager: PackageManager): string | undefined {
  let current: string | undefined = text;
  for (const batch of batches) {
    for (const { update, way } of batch.updates) {
      current =
        current === undefined
          ? undefined
          : predictedManifest(
              current,
              { kind: 'update', ...update },
              { section: way.section, prefix: way.prefix, extras: [], writer: writerOf(manager, way.by) },
            );
    }
  }
  return current;
}

/** The edits as the review shows them; each file is named once, so one step can write and take back all of them. */
function editPreviews(edits: readonly TextChange[]): readonly ChangePreview[] {
  assert(new Set(edits.map((edit) => edit.file)).size === edits.length, 'A package change edits each file once');
  assert(edits.length <= TEXT_STEP_LIMITS.filesMax, 'A package change edits a few files');
  return edits.map((edit) => previewOf(edit.file, edit.before ?? '', edit.after ?? ''));
}

/** Plans `change` against what was read; an error when it cannot be made at all. */
export async function planChange(
  read: ProjectRead,
  request: { readonly change: PackageChange; readonly scripts: ScriptsChoice },
  context: { readonly unsaved: boolean | undefined; readonly homePath: string | undefined; readonly packageManagerField: string | undefined },
): Promise<Result<PlannedChange, PackagesError>> {
  assert(path.isAbsolute(read.root), 'A plan is for an absolute project folder');
  if (read.manifest.kind !== 'read') {
    return err({ code: 'blocked' });
  }
  const { change } = request;
  if (change.kind === 'update-many') {
    return planUpdates(read, { change, scripts: request.scripts }, context);
  }
  const listed = sectionOf(read, change.name);
  const row = read.rows.find((each) => each.name === change.name);
  let action: ManagerAction;
  let section: PackageSection;
  // A version pnpm or Bun was given is written exactly; npm adds its `^`.
  let prefix: VersionPrefix = read.manager.manager === 'pnpm' || read.manager.manager === 'bun' ? '' : '^';
  let writer = writerOf(read.manager.manager, 'add');
  let extras: readonly string[] = [];
  let integration: ReturnType<typeof configChange> = { kind: 'none', config: undefined, snippet: undefined };
  switch (change.kind) {
    case 'add': {
      if (listed !== undefined) {
        return err({ code: 'invalid' });
      }
      section = change.section;
      integration = configChange(read.root, change);
      const known = change.integration ? knownIntegration(change.name) : undefined;
      extras = (known?.extras ?? []).filter((extra) => sectionOf(read, extra) === undefined);
      action = {
        kind: 'add',
        targets: [installTarget(change.name, change.version), ...extras.map((extra) => installTarget(extra, undefined))],
        section,
        exact: false,
      };
      break;
    }
    case 'update': {
      if (listed === undefined || row === undefined || row.source !== 'registry') {
        return err({ code: 'invalid' });
      }
      if (row.installed === change.version) {
        return err({ code: 'invalid' });
      }
      section = listed;
      const way = updateWay(managerWay(read, context.homePath), listed, row.wanted, change.version);
      prefix = way.prefix;
      writer = writerOf(read.manager.manager, way.by);
      action = updateAction(way, [installTarget(change.name, change.version)]);
      break;
    }
    case 'remove': {
      if (listed === undefined || row === undefined) {
        return err({ code: 'invalid' });
      }
      // astro.config still switches it on: removing it would break every build until that line goes.
      if (row.uses.includes('integration') || row.uses.includes('adapter') || row.uses.includes('astro')) {
        return err({ code: 'in-use' });
      }
      section = listed;
      writer = writerOf(read.manager.manager, 'remove');
      action = { kind: 'remove', names: [change.name] };
      break;
    }
    default: {
      const exhaustive: never = change;
      return exhaustive;
    }
  }
  const command = commandFor(planningContext(read, context), action, request.scripts);
  const files: ChangePreview[] = [];
  const before = read.manifestText;
  const predicted = before === undefined ? undefined : predictedManifest(before, change, { section, prefix, extras, writer });
  if (before !== undefined && predicted !== undefined && predicted !== before) {
    files.push(previewOf('package.json', before, predicted));
  }
  const companion = companionOf(read, change);
  const edits = [...(integration.config === undefined ? [] : [integration.config]), ...companion.edits];
  files.push(...editPreviews(edits));
  const major = change.kind === 'update' && row?.installed !== undefined && updateKindOf(row.installed, change.version) === 'major';
  const targets = targetsOf(action);
  const shown = {
    change,
    targets,
    command: commandText(command),
    files,
    major,
    integration: integration.kind,
    snippet: integration.snippet,
    notices: companion.notices,
    savePoint: savePointOf(context),
    uses: change.kind === 'remove' && row !== undefined ? row.uses : [],
    useFiles: change.kind === 'remove' && row !== undefined ? row.useFiles.map((file) => file.path) : [],
  };
  const plan: PackagesPlan = { digest: digestOf({ revision: read.revision, scripts: request.scripts, ...shown }), ...shown };
  return ok({ plan, actions: [action], edits, scripts: request.scripts, reviewedManifest: predicted });
}

function targetsOf(action: ManagerAction): readonly string[] {
  switch (action.kind) {
    case 'add':
    case 'update':
      return action.targets;
    case 'remove':
      return action.names;
    case 'install':
      return [];
    default: {
      const exhaustive: never = action;
      return exhaustive;
    }
  }
}

interface PlanContext {
  readonly unsaved: boolean | undefined;
  readonly homePath: string | undefined;
  readonly packageManagerField: string | undefined;
}

/** What commandFor needs to write a command for the review; nothing runs through it. */
function planningContext(read: ProjectRead, context: PlanContext): InstallerContext {
  return {
    root: read.root,
    manager: read.manager.manager,
    run: () => Promise.resolve(''),
    onLog: () => undefined,
    ...(context.homePath === undefined ? {} : { homePath: context.homePath }),
    packageManagerField: context.packageManagerField,
  };
}

function savePointOf(context: PlanContext): PackagesPlan['savePoint'] {
  if (context.unsaved === undefined) {
    return 'no-history';
  }
  return context.unsaved ? 'will-save' : 'clean';
}

/** Plans "Update all": its commands, package.json after every update, and whether any is a major version. */
function planUpdates(
  read: ProjectRead,
  request: { readonly change: Extract<PackageChange, { readonly kind: 'update-many' }>; readonly scripts: ScriptsChoice },
  context: PlanContext,
): Result<PlannedChange, PackagesError> {
  const batches = updateBatches(read, request.change.updates, context.homePath);
  if (batches === undefined) {
    return err({ code: 'invalid' });
  }
  // One command per batch, split so no command line names more than updateCommandNamesMax packages.
  const actions: ManagerAction[] = batches.flatMap((batch) => {
    const targets = batch.updates.map(({ update }) => installTarget(update.name, update.version));
    const chunks = Math.ceil(targets.length / PACKAGES_LIMITS.updateCommandNamesMax);
    return Array.from({ length: chunks }, (_, index) =>
      updateAction(batch.way, targets.slice(index * PACKAGES_LIMITS.updateCommandNamesMax, (index + 1) * PACKAGES_LIMITS.updateCommandNamesMax)),
    );
  });
  const commands = actions.map((action) => commandText(commandFor(planningContext(read, context), action, request.scripts)));
  const before = read.manifestText;
  const predicted = before === undefined ? undefined : predictedAfterUpdates(before, batches, read.manager.manager);
  const files: ChangePreview[] = before !== undefined && predicted !== undefined && predicted !== before ? [previewOf('package.json', before, predicted)] : [];
  const { edits, notices } = companionOf(read, request.change);
  files.push(...editPreviews(edits));
  const major = request.change.updates.some((update) => {
    const installed = read.rows.find((row) => row.name === update.name)?.installed;
    return installed !== undefined && updateKindOf(installed, update.version) === 'major';
  });
  const shown = {
    change: request.change,
    targets: actions.flatMap((action) => targetsOf(action)),
    command: commands.join('\n'),
    files,
    major,
    integration: 'none' as const,
    snippet: undefined,
    notices,
    savePoint: savePointOf(context),
    uses: [],
    useFiles: [],
  };
  assert(shown.targets.length === request.change.updates.length, 'planUpdates: one target per update');
  const plan: PackagesPlan = { digest: digestOf({ revision: read.revision, scripts: request.scripts, ...shown }), ...shown };
  return ok({ plan, actions, edits, scripts: request.scripts, reviewedManifest: predicted });
}
