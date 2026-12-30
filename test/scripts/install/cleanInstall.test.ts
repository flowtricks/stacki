// Goal: catch manifest/lockfile drift without trusting the developer's node_modules, or the developer's npm.
// Method: ask npm to plan clean installs in disposable directories for each release target. Offline dry runs neither
// download packages nor run lifecycle scripts. Each lockfile is planned twice: by the active npm, and by the npm that
// ships inside Node, which is the one GitHub installs with (scripts/release/shippedNpm.ts). Where that npm is not to be
// had the suite fails and says why. The override that npm 11 accepted and npm 10 refused in 1.4.36 is kept as proof
// that the second plan refuses what the first lets through.
import assert from 'node:assert/strict';
import { spawnSync, type SpawnSyncReturns } from 'node:child_process';
import { copyFileSync, existsSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { findShippedNpm, type ShippedNpmProbe } from '#dist/scripts/release/shippedNpm.js';
import { record } from '#dist/shared/core/boundary.js';
import { removeFolder } from '../../helpers/removeFolder.ts';

const STUDIO = ['studio/package.json', 'studio/package-lock.json'] as const;
const INPUTS = [
  ['package.json', 'package-lock.json'],
  STUDIO,
  ['studio/test/fixtures/site/package.json', 'studio/test/fixtures/site/package-lock.json'],
] as const;
const TARGETS = [
  { os: 'darwin', cpu: 'arm64' },
  { os: 'darwin', cpu: 'x64' },
  { os: 'win32', cpu: 'x64' },
  { os: 'linux', cpu: 'x64' },
] as const;
type Target = (typeof TARGETS)[number];

function readRecord(file: string): Record<string, unknown> {
  const input: unknown = JSON.parse(readFileSync(file, 'utf8'));
  return record(input);
}

const packageVersion = (file: string): string | undefined => {
  if (!existsSync(file)) {
    return undefined;
  }
  const { version } = readRecord(file);
  return typeof version === 'string' ? version : undefined;
};
const PROBE: ShippedNpmProbe = {
  nodePath: realpathSync.native(process.execPath),
  nodeVersion: process.versions.node,
  platform: process.platform,
  pinnedNode: readFileSync('.nvmrc', 'utf8'),
  packageVersion,
};

function shippedNpmCLI(): string {
  const npm = findShippedNpm(PROBE);
  if (npm.kind === 'unavailable') {
    assert.fail(npm.reason);
  }
  return npm.cli;
}

// Plans with npm by its own script under this Node, or, with no script to go by, the npm on PATH.
function planInstall(npmCLI: string | undefined, directory: string, target: Target): SpawnSyncReturns<string> {
  const result: SpawnSyncReturns<string> = spawnSync(
    npmCLI === undefined ? 'npm' : process.execPath,
    [
      ...(npmCLI === undefined ? [] : [npmCLI]),
      'ci',
      '--dry-run',
      '--ignore-scripts',
      '--offline',
      '--no-audit',
      '--no-fund',
      '--include=dev',
      '--include=optional',
      `--os=${target.os}`,
      `--cpu=${target.cpu}`,
    ],
    {
      cwd: directory,
      encoding: 'utf8',
      timeout: 60000,
      maxBuffer: 2_000_000,
      shell: npmCLI === undefined && process.platform === 'win32',
    },
  );
  assert.equal(result.error, undefined, String(result.error));
  return result;
}

function inCopy(manifest: string, lockfile: string, act: (directory: string) => void): void {
  const directory = mkdtempSync(join(tmpdir(), 'stacki-clean-install-'));
  try {
    copyFileSync(manifest, join(directory, 'package.json'));
    copyFileSync(lockfile, join(directory, 'package-lock.json'));
    act(directory);
    assert.deepEqual(readFileSync(join(directory, 'package-lock.json')), readFileSync(lockfile));
  } finally {
    removeFolder(directory);
  }
}

const NPMS = [
  // Git hooks invoke the gate directly, outside npm's environment. In that case
  // use the npm on PATH, which is the same entry a manual npm test would launch.
  { name: 'the active npm', cli: (): string | undefined => process.env['npm_execpath'] },
  { name: 'the npm GitHub installs with', cli: shippedNpmCLI },
] as const;

// publish-create-stacki.yml runs on another Node, with an npm of its own. Its `npm ci` steps have installed these very
// lockfiles before any suite starts there, and Check has with Node's npm. Nowhere else may the plan be left out.
const installedByWorkflow = process.env['GITHUB_ACTIONS'] === 'true' && process.versions.node.split('.')[0] !== PROBE.pinnedNode.trim();

for (const npm of NPMS) {
  const skip = npm.cli === shippedNpmCLI && installedByWorkflow ? 'this workflow installs with another Node and its own npm' : false;
  for (const [manifest, lockfile] of INPUTS) {
    test(`${manifest} has a clean install plan for every release target with ${npm.name}`, { skip }, () => {
      const cli = npm.cli();
      inCopy(manifest, lockfile, (directory) => {
        for (const target of TARGETS) {
          const { status, stderr, stdout } = planInstall(cli, directory, target);
          assert.equal(status, 0, `${npm.name} refuses ${lockfile} (${target.os}/${target.cpu}):\n${stderr}\n${stdout}`);
        }
      });
    });
  }
}

test('the npm GitHub installs with refuses the override that stopped 1.4.36', { skip: installedByWorkflow }, () => {
  const cli = shippedNpmCLI();
  inCopy(...STUDIO, (directory) => {
    const manifest = readRecord(join(directory, 'package.json'));
    const overrides = { ws: '$ws', 'css-what': '^8.1.0', 'css-select@^6.0.0': '^7.0.0' };
    writeFileSync(join(directory, 'package.json'), JSON.stringify({ ...manifest, overrides }));
    const { status, stderr } = planInstall(cli, directory, TARGETS[0]);
    assert.notEqual(status, 0, 'the plan passed');
    assert.match(stderr, /css-select/, 'for the package the override moves');
  });
});

test('only the npm inside the pinned Node counts; anything else is a reason, never a path', () => {
  const at = (change: { readonly [Key in keyof ShippedNpmProbe]?: ShippedNpmProbe[Key] }): ReturnType<typeof findShippedNpm> =>
    findShippedNpm({
      nodePath: '/opt/node/bin/node',
      nodeVersion: '22.23.4',
      platform: 'linux',
      pinnedNode: '22\n',
      packageVersion: () => '10.9.9',
      ...change,
    });
  assert.deepEqual(at({}), { kind: 'found', cli: '/opt/node/lib/node_modules/npm/bin/npm-cli.js', version: '10.9.9' });
  assert.deepEqual(at({ platform: 'win32', nodePath: 'C:\\node\\node.exe' }), {
    kind: 'found',
    cli: 'C:\\node\\node_modules\\npm\\bin\\npm-cli.js',
    version: '10.9.9',
  });
  const refused = [
    [at({ nodeVersion: '24.1.0' }), /this is Node 24\.1\.0, and GitHub installs with Node 22/],
    [at({ nodeVersion: '24.1.0', pinnedNode: '24' }), /which npm Node 24 ships is not recorded/],
    [at({ packageVersion: () => undefined }), /has no npm in \/opt\/node\/lib\/node_modules\/npm/],
    [at({ packageVersion: () => '11.5.2' }), /holds npm 11\.5\.2, not the npm 10/],
  ] as const;
  for (const [answer, reason] of refused) {
    assert.equal(answer.kind, 'unavailable');
    assert.match(answer.kind === 'unavailable' ? answer.reason : '', reason);
  }
});
