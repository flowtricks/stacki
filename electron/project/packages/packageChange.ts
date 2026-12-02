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
import { knownIntegration } from '../../../shared/properties/packages/packageGlossary';
import type { PackageChange, PackagesError, PackagesPlan, PackageSection, ScriptsChoice } from '../../../shared/properties/packages/packagesContract';
import { parseVersion, updateKindOf } from '../../../shared/properties/packages/semver';
import { previewOf, type ChangePreview } from '../../../shared/properties/siteSettings/changePreview';
import { addIntegration, quoted, styleOf } from '../astroConfig/configEdit';
import { readSiteConfig } from '../siteSettings/siteSettingsState';
import type { TextChange } from '../changeSteps/textSteps';
import { predictedManifest } from './manifestPreview';
import { commandText, installTarget, type ManagerAction } from './packageCommands';
import { commandFor } from './packageInstaller';
import type { ProjectRead } from './projectPackages';

export interface PlannedChange {
  readonly plan: PackagesPlan;
  readonly action: ManagerAction;
  /** astro.config's change, written after the install, when an integration is switched on. */
  readonly config: TextChange | undefined;
  readonly scripts: ScriptsChoice;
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
  const listed = sectionOf(read, change.name);
  const row = read.rows.find((each) => each.name === change.name);
  let action: ManagerAction;
  let section: PackageSection;
  let exact = false;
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
        exact,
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
      exact = parseVersion(row.wanted) !== undefined;
      action = { kind: 'add', targets: [installTarget(change.name, change.version)], section, exact };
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
      action = { kind: 'remove', names: [change.name] };
      break;
    }
    default: {
      const exhaustive: never = change;
      return exhaustive;
    }
  }
  const command = commandFor(
    {
      root: read.root,
      manager: read.manager.manager,
      run: () => Promise.resolve(''),
      onLog: () => undefined,
      ...(context.homePath === undefined ? {} : { homePath: context.homePath }),
      packageManagerField: context.packageManagerField,
    },
    action,
    request.scripts,
  );
  const files: ChangePreview[] = [];
  const before = read.manifestText;
  const predicted = before === undefined ? undefined : predictedManifest(before, change, { section, exact, extras });
  if (before !== undefined && predicted !== undefined && predicted !== before) {
    files.push(previewOf('package.json', before, predicted));
  }
  if (integration.config !== undefined && integration.config.before !== undefined && integration.config.after !== undefined) {
    files.push(previewOf(integration.config.file, integration.config.before, integration.config.after));
  }
  const major = change.kind === 'update' && row?.installed !== undefined && updateKindOf(row.installed, change.version) === 'major';
  const targets = action.kind === 'add' ? action.targets : action.kind === 'remove' ? action.names : [];
  const shown = {
    change,
    targets,
    command: commandText(command),
    files,
    major,
    integration: integration.kind,
    snippet: integration.snippet,
    savePoint: context.unsaved === undefined ? ('no-history' as const) : context.unsaved ? ('will-save' as const) : ('clean' as const),
    uses: change.kind === 'remove' && row !== undefined ? row.uses : [],
    useFiles: change.kind === 'remove' && row !== undefined ? row.useFiles.map((file) => file.path) : [],
  };
  const plan: PackagesPlan = { digest: digestOf({ revision: read.revision, scripts: request.scripts, ...shown }), ...shown };
  return ok({ plan, action, config: integration.config, scripts: request.scripts });
}
