// How a publish runs one of the site's package.json scripts: with the site's own package manager when it is pnpm or
// Bun, else with npm, as it always was.
//
// Why not npm for every site: `pnpm init` writes `devEngines.packageManager` into package.json, and npm then refuses to
// run any script there (EBADDEVENGINES), so such a site could never be published.
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { toRecord } from '../../shared/core/record';
import { scriptCommand } from '../../shared/properties/publishCommands';
import { detectPackageManager } from './packageManager';
import { packageManagerInstalled, type ExecutableCommand } from './publishExecutable';

// A publish runs in a copy of the site whose node_modules is a link to the real one.
// - Since pnpm 11, `pnpm run` first installs when node_modules does not look like this folder's own, which the copy's
//   never does: it would write through the link into the person's node_modules, for a folder that is deleted minutes
//   later. Off for the run, and by variable rather than by option, so a script that calls pnpm itself is covered too.
// - pnpm also replaces itself with the version package.json names, downloading it when it is not here. A publish runs
//   installed tools only; any pnpm can run a script.
// - pnpm 8 skipped `prebuild` and `postbuild` unless told; npm never does, and publishing ran them until now.
// Each setting is given in both spellings: pnpm 11 reads `pnpm_config_*`, earlier versions `npm_config_*`.
const PNPM_SCRIPT_ENVIRONMENT: Readonly<Record<string, string>> = {
  pnpm_config_verify_deps_before_run: 'false',
  npm_config_verify_deps_before_run: 'false',
  pnpm_config_pm_on_fail: 'ignore',
  npm_config_manage_package_manager_versions: 'false',
  pnpm_config_enable_pre_post_scripts: 'true',
  npm_config_enable_pre_post_scripts: 'true',
};

/** What package.json says a script runs; undefined when it cannot be read or has no such script. */
export async function siteScript(root: string, script: string): Promise<string | undefined> {
  try {
    const manifest: unknown = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'));
    const command = toRecord(toRecord(manifest)?.['scripts'])?.[script];
    return typeof command === 'string' ? command : undefined;
  } catch {
    // Running the script says what is wrong with the file.
    return undefined;
  }
}

/** The command that runs `script`. A site whose manager is not on this computer falls back to npm, which comes with Node. */
export function siteScriptCommand(root: string, script: string, installed: typeof packageManagerInstalled = packageManagerInstalled): ExecutableCommand {
  const npm = scriptCommand(script);
  const manager = detectPackageManager(root);
  switch (manager) {
    case 'pnpm': {
      const executable = installed(root, manager) ? manager : npm.executable;
      return { ...npm, executable, environment: PNPM_SCRIPT_ENVIRONMENT };
    }
    case 'bun':
      return installed(root, manager) ? { ...npm, executable: manager } : npm;
    case 'npm':
    case 'yarn':
      return npm;
    default: {
      const exhaustive: never = manager;
      return exhaustive;
    }
  }
}
