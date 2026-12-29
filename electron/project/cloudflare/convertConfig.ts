// Makes cloudflare.config.ts from a site's Wrangler file, for @astrojs/cloudflare 15, which no longer reads the latter.
//
// Cloudflare's own `cf migrate` does the converting, so the new file is written the way Cloudflare writes it and Stacki
// holds no copy of the format. What stays here is only what the tool does not do:
//
// - It runs in a temporary folder, on a copy of the settings, never in the site: `cf migrate` also installs packages and
//   rewrites package.json and the Vite config, which a review has not shown yet. The folder holds a made-up Vite project,
//   because without one the tool picks another kind of project. npm is told it is offline, so the install the tool
//   tries last ends at once; by then the config is written.
// - Passwords and keys are taken out first. The tool would copy a database password (`localConnectionString`) into the
//   new file; a variable whose name says it is a secret becomes one the Worker must be given, without its value.
// - The tool leaves a line that throws when something could not be carried over. The site would not build until someone
//   removed it, so it is taken out here, and what it stands for is returned for the review to name.
import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { toArray, toRecord } from '../../../shared/core/record';
import { err, ok, type Result } from '../../../shared/core/result';
import { problemOf } from '../../../shared/properties/describedError';
import type { LeftSetting } from '../../../shared/properties/packages/leftSetting';
import { secretLooking } from '../../../shared/properties/settingTrace/secretNames';
import { appToolsDirectory, CF_PIN, pinnedToolRoot } from '../publishToolInstall';
import { publishEnvironment } from '../publishEnvironment';
import { workerConfigParse } from '../publishWorkerConfig';
import { ensurePinnedCf } from './cfTool';
import { CLOUDFLARE_CONFIG } from './siteVersion';

type Table = Readonly<Record<string, unknown>>;

export interface ConvertedConfig {
  readonly text: string;
  readonly left: readonly LeftSetting[];
}

/** `unreadable`: the Wrangler file is not valid. `failed`: the tool could not be had, or wrote nothing usable. */
export type ConversionFailure = 'unreadable' | 'failed';

const CONVERT_LIMITS = {
  /** Measured at 0.4 seconds; the rest is for a slow disk. */
  runMsMax: 60_000,
} as const satisfies Record<string, number>;

/** Runs `cf migrate` in a folder and answers all it printed; a non-zero end is expected (above). A test stands in for it. */
export type MigrateRun = (folder: string, options: { readonly mode: 'list' | 'write' }) => Promise<string>;

export async function convertWranglerConfig(
  filename: string,
  source: string,
  migrate: MigrateRun = runMigrate,
): Promise<Result<ConvertedConfig, ConversionFailure>> {
  let settings: Table;
  try {
    settings = workerConfigParse(filename, source);
  } catch {
    return err('unreadable');
  }
  const { kept, secrets } = withoutSecrets(settings);
  let folder: string | undefined;
  try {
    folder = await mkdtemp(path.join(tmpdir(), 'stacki-cloudflare-'));
    await writeStub(folder, kept);
    const listed = await migrate(folder, { mode: 'list' });
    await migrate(folder, { mode: 'write' });
    const text = usableConfig(await readFile(path.join(folder, CLOUDFLARE_CONFIG), 'utf8'));
    return text === undefined ? err('failed') : ok({ text, left: [...secrets, ...leftByTool(listed)] });
  } catch (failure: unknown) {
    console.warn('Cloudflare’s tool did not convert the Wrangler file.', problemOf(failure).message);
    return err('failed');
  } finally {
    if (folder !== undefined) {
      await rm(folder, { recursive: true, force: true }).catch(() => undefined);
    }
  }
}

/** The settings without the values that are passwords or keys, at the top level and in every environment. */
export function withoutSecrets(settings: Table): { readonly kept: Table; readonly secrets: readonly LeftSetting[] } {
  const top = sectionWithoutSecrets(settings, '');
  const environments = toRecord(settings['env']);
  if (environments === undefined) {
    return top;
  }
  const secrets = [...top.secrets];
  const kept = Object.entries(environments).map(([name, input]): readonly [string, unknown] => {
    const section = toRecord(input);
    if (section === undefined) {
      return [name, input];
    }
    const cleaned = sectionWithoutSecrets(section, `env.${name}.`);
    secrets.push(...cleaned.secrets);
    return [name, cleaned.kept];
  });
  return { kept: { ...top.kept, env: Object.fromEntries(kept) }, secrets };
}

function sectionWithoutSecrets(section: Table, prefix: string): { readonly kept: Table; readonly secrets: readonly LeftSetting[] } {
  const secrets: LeftSetting[] = [];
  const leave = (setting: string): void => void secrets.push({ path: `${prefix}${setting}`, reason: { kind: 'secret' } });
  const kept: Record<string, unknown> = { ...section };
  const variables = toRecord(section['vars']);
  if (variables !== undefined) {
    const names = Object.keys(variables).filter((name) => name !== '' && !name.startsWith('PUBLIC_') && secretLooking(name));
    names.forEach((name) => leave(`vars.${name}`));
    if (names.length > 0) {
      const secret = toRecord(section['secrets']);
      kept['vars'] = Object.fromEntries(Object.entries(variables).filter(([name]) => !names.includes(name)));
      kept['secrets'] = { ...secret, required: [...new Set([...(toArray(secret?.['required']) ?? []), ...names])] };
    }
  }
  const withoutField = (list: string, field: string): void => {
    const entries = toArray(section[list]);
    if (entries === undefined) {
      return;
    }
    kept[list] = entries.map((input, index) => {
      const entry = toRecord(input);
      if (entry?.[field] === undefined) {
        return input;
      }
      leave(`${list}.${index}.${field}`);
      const { [field]: secret, ...rest } = entry;
      void secret;
      return rest;
    });
  };
  withoutField('hyperdrive', 'localConnectionString');
  withoutField('r2_buckets', 'local_dev');
  return { kept, secrets };
}

const STUB_FILES = {
  'package.json': JSON.stringify({
    name: 'stacki-convert',
    private: true,
    scripts: { deploy: 'cf deploy', dev: 'cf dev', build: 'vite build' },
    devDependencies: { [CF_PIN.name]: CF_PIN.version, '@cloudflare/vite-plugin': '^2.0.0', typescript: '^5.0.0', vite: '^7.0.0' },
  }),
  // Names npm as the package manager, so the tool does not go looking for another.
  'package-lock.json': JSON.stringify({ name: 'stacki-convert', lockfileVersion: 3, requires: true, packages: {} }),
  'vite.config.mjs':
    "import { defineConfig } from 'vite';\nimport { cloudflare } from '@cloudflare/vite-plugin';\nexport default defineConfig({ plugins: [cloudflare()] });\n",
} as const satisfies Record<string, string>;

async function writeStub(folder: string, settings: Table): Promise<void> {
  await mkdir(path.join(folder, 'home'));
  for (const [name, text] of Object.entries(STUB_FILES)) {
    await writeFile(path.join(folder, name), text, { flag: 'wx' });
  }
  await writeFile(path.join(folder, 'wrangler.json'), JSON.stringify(settings), { flag: 'wx' });
}

async function runMigrate(folder: string, { mode }: { readonly mode: 'list' | 'write' }): Promise<string> {
  const tool = await ensurePinnedCf();
  if (!tool.ok) {
    throw new Error(tool.error.message);
  }
  const entry = path.join(pinnedToolRoot(appToolsDirectory(), CF_PIN), 'node_modules', 'cf', 'bin', 'cf');
  const home = path.join(folder, 'home');
  const environment: NodeJS.ProcessEnv = {
    ...publishEnvironment(),
    // The tool keeps its settings and sign-in in the home folder: this run reads and writes neither.
    HOME: home,
    USERPROFILE: home,
    APPDATA: home,
    LOCALAPPDATA: home,
    XDG_CONFIG_HOME: home,
    XDG_CACHE_HOME: home,
    npm_config_cache: path.join(home, 'npm'),
    npm_config_offline: 'true',
    CF_SEND_TELEMETRY: 'false',
    DO_NOT_TRACK: '1',
    CI: 'true',
    NO_COLOR: '1',
  };
  for (const name of Object.keys(environment)) {
    if (/^(?:CLOUDFLARE_|CF_API_|CF_ACCOUNT_)/.test(name)) {
      delete environment[name];
    }
  }
  return new Promise((resolve, reject) => {
    const child = execFile(
      process.platform === 'win32' ? 'node.exe' : 'node',
      [entry, 'migrate', '--force', ...(mode === 'list' ? ['--dry-run'] : [])],
      {
        cwd: folder,
        env: environment,
        encoding: 'utf8',
        shell: false,
        windowsHide: true,
        timeout: CONVERT_LIMITS.runMsMax,
        killSignal: 'SIGKILL',
        maxBuffer: Infinity,
      },
      (error, stdout, stderr) => {
        if (error !== null && typeof error.code !== 'number') {
          // It did not start, or was stopped for time; an exit code alone is how it ends here.
          reject(new Error(error.message));
        } else {
          resolve(`${stdout}\n${stderr}`);
        }
      },
    );
    child.stdin?.end();
  });
}

/**
 * What the tool lists as not carried over: `├─ [required] <path>: <why>`. An `[info]` line is mostly advice about a setting
 * that was carried over, which the new file repeats beside it; one that says it was not migrated counts too.
 */
export function leftByTool(printed: string): readonly LeftSetting[] {
  const left: LeftSetting[] = [];
  for (const line of printed.split(/\r?\n/)) {
    const match = /^[├└]─ \[(required|info)\] ([^:]+): (.+)$/.exec(line);
    const setting = match?.[2];
    const text = match?.[3];
    if (setting !== undefined && text !== undefined && (match?.[1] === 'required' || text.includes('was not migrated'))) {
      left.push({ path: setting.replace(/^config\./, ''), reason: { kind: 'tool', text } });
    }
  }
  return left;
}

/** The written file without the line that stops it from loading; undefined when it is not a whole config. */
function usableConfig(written: string): string | undefined {
  const text = written
    .replace(/^throw new Error\("Migration incomplete\.[^\n]*\n\n?/m, '')
    .replace(/^\/\*\*\n \* This migration needs manual work\.[^\n]*\n \*\/\n/m, '');
  if (/^throw /m.test(text)) {
    // Another version of the tool can word its stop another way: a file that still throws would stop the site.
    return undefined;
  }
  return /^export default defineConfig\(/m.test(text) && text.trimEnd().endsWith(';') ? text : undefined;
}
