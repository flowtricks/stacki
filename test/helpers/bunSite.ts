// A small site for a real Bun, with no network: the registry of test/helpers/pnpmSite.ts serves packages made in
// memory, and Bun keeps its cache, global folder and temporary files in the test's own folder, never in the person's.
// Bun is the repository's development dependency (node_modules/bun), which `npm ci` installs on every machine and in
// CI; STACKI_TEST_BUN names the folder of another version's `bun` to run the same suite on it.
//
// Bun installs in two layouts, and a feature must work in both:
// - `hoisted`: one flat node_modules, like npm's. Every package, direct or not, is at `node_modules/<name>`.
// - `isolated`: like pnpm's. `node_modules/<name>` is a link, made for direct dependencies only; the packages are in
//   `node_modules/.bun/<name>@<version>/node_modules/<name>`, each beside links to what it depends on. In a workspace
//   the store is in the root's node_modules and each member has its own node_modules of links.
// The layout is always written to bunfig.toml, because Bun's own default depends on its version and on the project.
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { runCreateCommand } from '#dist/electron/project/starter.js';
import { programOnPath } from './packagesStandIn.ts';
import { startRegistry, type FixtureLibrary } from './pnpmSite.ts';

export const BUN_LAYOUTS = ['hoisted', 'isolated'] as const;
export type BunLayout = (typeof BUN_LAYOUTS)[number];

export interface BunSite {
  /** The folder holding the site, its cache and its home. */
  readonly parent: string;
  readonly root: string;
  readonly version: string;
  /** Runs Bun in the site as a person would in a terminal; its output, or an assertion failure when it fails. */
  readonly bun: (args: readonly string[], cwd?: string) => Promise<string>;
}

/** The first folder of PATH for these tests: the repository's Bun, or the one STACKI_TEST_BUN names. */
export function testBunFolder(): string {
  return process.env['STACKI_TEST_BUN'] ?? path.resolve('node_modules/.bin');
}

/**
 * A temporary site, installed by the real Bun from the local registry, with that Bun first on PATH. A workspace is a
 * `manifest` with `workspaces` and the members' package.json among `files`.
 */
export async function bunSite(
  context: { readonly after: (run: () => void) => void },
  options: {
    readonly layout: BunLayout;
    readonly library: FixtureLibrary;
    readonly manifest: Readonly<Record<string, unknown>>;
    readonly files?: Readonly<Record<string, string>>;
  },
): Promise<BunSite> {
  const parent = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-bun-')));
  const root = path.join(parent, 'site');
  const home = path.join(parent, 'home');
  const temporary = path.join(parent, 'temporary');
  for (const folder of [root, home, temporary]) {
    fs.mkdirSync(folder);
  }
  const registry = await startRegistry(options.library);
  // Every place Bun keeps something of its own, on each platform.
  const environment: Readonly<Record<string, string>> = {
    PATH: `${testBunFolder()}${path.delimiter}${process.env['PATH'] ?? ''}`,
    HOME: home,
    USERPROFILE: home,
    LOCALAPPDATA: path.join(home, 'local'),
    APPDATA: path.join(home, 'roaming'),
    XDG_CONFIG_HOME: path.join(home, 'config'),
    XDG_CACHE_HOME: path.join(home, 'cache'),
    XDG_DATA_HOME: path.join(home, 'data'),
    BUN_INSTALL: path.join(home, 'bun'),
    BUN_INSTALL_CACHE_DIR: path.join(home, 'bun-cache'),
    BUN_TMPDIR: temporary,
    BUN_CONFIG_REGISTRY: `${registry.url}/`,
    npm_config_registry: `${registry.url}/`,
    DO_NOT_TRACK: '1',
  };
  const previous = Object.keys(environment).map((name) => [name, process.env[name]] as const);
  Object.assign(process.env, environment);
  context.after(() => {
    registry.close();
    for (const [name, value] of previous) {
      if (value === undefined) {
        delete process.env[name];
      } else {
        process.env[name] = value;
      }
    }
    // Bounded retries: Windows reports EBUSY for a moment while an ended Bun's handles close.
    fs.rmSync(parent, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  });
  const found = programOnPath('bun', { platform: process.platform, environment: process.env, fileExists: (file) => fs.existsSync(file) });
  assert.equal(found === undefined ? undefined : path.dirname(found), testBunFolder(), 'the Bun found first is the one under test');
  const files: Readonly<Record<string, string>> = {
    'package.json': `${JSON.stringify({ name: 'site', private: true, ...options.manifest }, null, 2)}\n`,
    'bunfig.toml': `[install]\nlinker = "${options.layout}"\nregistry = "${registry.url}/"\n`,
    ...options.files,
  };
  for (const [file, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), text);
  }
  // The app's own runner, which finds bun.exe or bun.cmd through cmd.exe on Windows.
  const bun = (args: readonly string[], cwd = root): Promise<string> => runCreateCommand('bun', args, cwd);
  const version = (await bun(['--version'], home)).trim();
  assert.match(version, /^\d+\.\d+\.\d+/, 'a real Bun answers with its version (an npm install without scripts leaves a placeholder)');
  await bun(['install', '--ignore-scripts']);
  return { parent, root, version, bun };
}
