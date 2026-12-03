// Goal: a package manager command means the same thing on Windows as elsewhere, and the Packages tests' stand-in
// npm is the npm Windows runs. On Windows the runner (starter.ts) starts `npm`, `pnpm`, `yarn` or `bun` through
// cmd.exe, which finds `npm.cmd` by PATH and PATHEXT and reads `^ & | < > % ! " ( )` and spaces as its own syntax:
// `--save-prefix=^` reached npm as `--save-prefix=`, so a range became an exact version. And the stand-in npm was a
// bare `npm` file, which cmd.exe never runs, so the real npm reached the registry in CI.
// Methodology: every command managerCommand can make, for every manager, action and option, is checked against
// cmd.exe's syntax characters (a list written here, not the product's own alphabet), and an unsafe argument is shown
// to crash. The stand-in's launchers are resolved with the Windows resolver from dist/ (PATH order × PATHEXT, on
// path.win32 and an in-memory file system), so the lookup is tested on any host; the earlier bare `npm` is resolved
// too, to show it lost to the real npm.cmd.
import assert from 'node:assert/strict';
import * as path from 'node:path';
import { test } from 'node:test';
import { resolveWindowsCommand, type CommandFileSystem } from '#dist/electron/handlers/ai/windowsCommand.js';
import { commandNeedsShell } from '#dist/electron/lib/platform.js';
import { managerCommand, type ManagerAction } from '#dist/electron/project/packages/packageCommands.js';
import { PACKAGE_MANAGERS } from '#dist/shared/properties/packageManager.js';
import { programOnPath, standInLaunchers } from '../../../helpers/packagesStandIn.ts';

const win = path.win32;

/** What cmd.exe reads as its own syntax on a command line, or as a word break. */
const CMD_SYNTAX = /[\s^&|<>%!"()]/;

const ACTIONS: readonly ManagerAction[] = [
  { kind: 'add', targets: ['tiny-lib@1.1.0', '@astrojs/mdx@4.3.0'], section: 'dependencies', exact: false },
  { kind: 'add', targets: ['tiny-lib@8.0.0-beta.2'], section: 'devDependencies', exact: true },
  { kind: 'remove', names: ['tiny-lib', '@scope/x.y_z~w'] },
  { kind: 'install' },
];

test('no manager argument holds anything cmd.exe would read as syntax, so Windows runs what the review shows', () => {
  let checked = 0;
  for (const manager of PACKAGE_MANAGERS) {
    assert.equal(commandNeedsShell(manager, 'win32'), true, `${manager} goes through cmd.exe on Windows`);
    assert.equal(commandNeedsShell(manager, 'darwin'), false, `${manager} runs with no shell elsewhere`);
    for (const action of ACTIONS) {
      for (const scripts of ['blocked', 'allowed'] as const) {
        for (const modernYarn of [false, true]) {
          const command = managerCommand(manager, action, { scripts, modernYarn });
          for (const argument of command.args) {
            assert.doesNotMatch(argument, CMD_SYNTAX, `${manager} ${action.kind}: ${argument}`);
            checked += 1;
          }
        }
      }
    }
  }
  assert.ok(checked > 100, 'every combination was checked');
});

test('npm is asked for a ^ range through its variable, never on the command line', () => {
  const range = managerCommand(
    'npm',
    { kind: 'add', targets: ['tiny-lib@1.1.0'], section: 'dependencies', exact: false },
    { scripts: 'blocked', modernYarn: false },
  );
  assert.deepEqual(range.args, ['install', 'tiny-lib@1.1.0', '--save-prod', '--no-audit', '--no-fund', '--ignore-scripts']);
  assert.deepEqual(range.env, { npm_config_save_prefix: '^' });
  assert.ok(!range.args.some((argument) => argument.includes('^')));
  const exact = managerCommand(
    'npm',
    { kind: 'add', targets: ['tiny-lib@1.1.0'], section: 'dependencies', exact: true },
    { scripts: 'blocked', modernYarn: false },
  );
  assert.ok(exact.args.includes('--save-exact'));
  assert.deepEqual(exact.env, {}, 'an exact version needs no prefix');
});

test('an argument cmd.exe would rewrite is a programmer error and crashes', () => {
  for (const target of ['tiny-lib@^1.0.0', 'a&b', 'x y', 'x%PATH%']) {
    assert.throws(
      () => managerCommand('npm', { kind: 'add', targets: [target], section: 'dependencies', exact: true }, { scripts: 'blocked', modernYarn: false }),
      /Assertion failed: A manager argument holds nothing cmd\.exe reads as syntax/,
      target,
    );
  }
});

function fakeFileSystem(files: readonly string[]): CommandFileSystem {
  const lower = new Set(files.map((file) => file.toLowerCase()));
  return { fileExists: (file) => lower.has(file.toLowerCase()), readText: () => undefined, listDirectory: () => [] };
}

function resolveNpm(files: readonly string[]): string {
  const resolved = resolveWindowsCommand(
    { command: 'npm', args: ['install', '--prefer-offline'] },
    {
      platform: 'win32',
      environment: { Path: 'C:\\Temp\\stacki-packages-1\\bin;C:\\Program Files\\nodejs', PATHEXT: '.COM;.EXE;.BAT;.CMD' },
      home: 'C:\\Users\\person',
      execPath: 'C:\\Stacki\\Stacki.exe',
      fileSystem: fakeFileSystem(files),
    },
  );
  assert.ok(resolved.ok, resolved.ok ? '' : resolved.error);
  return [resolved.value.command.command, ...resolved.value.command.args].join(' ');
}

test('the stand-in npm is the npm Windows finds first on PATH; a bare npm file never was', () => {
  const bin = 'C:\\Temp\\stacki-packages-1\\bin';
  const realNpm = win.join('C:\\Program Files\\nodejs', 'npm.cmd');
  const launchers = standInLaunchers('npm', 'process.exit(0);\n', 'win32', 'C:\\node\\node.exe');
  assert.deepEqual(
    launchers.map((launcher) => launcher.file),
    ['npm.cjs', 'npm.cmd'],
  );
  const shim = launchers.find((launcher) => launcher.file === 'npm.cmd');
  assert.equal(shim?.text, '@"C:\\node\\node.exe" "%~dp0npm.cjs" %*\r\n', 'the shim runs the script beside it, every argument passed on');
  const found = resolveNpm([realNpm, ...launchers.map((launcher) => win.join(bin, launcher.file))]);
  assert.match(found, /"C:\\Temp\\stacki-packages-1\\bin\\npm\.cmd" install --prefer-offline/);
  // The earlier stand-in: one extensionless `npm`, which PATHEXT never names, so the real npm ran.
  const bare = resolveNpm([realNpm, win.join(bin, 'npm')]);
  assert.match(bare, /Program Files\\nodejs\\npm\.cmd/);
  assert.doesNotMatch(bare, /stacki-packages-1/);
});

test('off Windows the stand-in is one executable script with a shebang', () => {
  const launchers = standInLaunchers('astro', 'process.exit(0);\n', 'linux', '/usr/bin/node');
  assert.deepEqual(launchers, [{ file: 'astro', text: '#!/usr/bin/node\nprocess.exit(0);\n', executable: true }]);
});

test('the stand-in site refuses to start when the npm found first is not its stand-in', () => {
  const bin = 'C:\\Temp\\stacki-packages-1\\bin';
  const realNpm = 'C:\\Program Files\\nodejs\\npm.cmd';
  const environment = { Path: `${bin};C:\\Program Files\\nodejs`, PATHEXT: '.COM;.EXE;.BAT;.CMD' };
  const exists = (files: readonly string[]) => (file: string) => files.some((known) => known.toLowerCase() === file.toLowerCase());
  const launchers = standInLaunchers('npm', 'process.exit(0);\n', 'win32', 'C:\\node\\node.exe').map((launcher) => win.join(bin, launcher.file));
  assert.equal(programOnPath('npm', { platform: 'win32', environment, fileExists: exists([realNpm, ...launchers]) }), win.join(bin, 'npm.cmd'));
  // The earlier bare stand-in: Windows finds the real npm.cmd, which the site's own check now names before any test.
  assert.equal(programOnPath('npm', { platform: 'win32', environment, fileExists: exists([realNpm, win.join(bin, 'npm')]) }), realNpm);
  assert.equal(programOnPath('npm', { platform: 'win32', environment, fileExists: exists([]) }), undefined);
  assert.equal(
    programOnPath('npm', {
      platform: 'linux',
      environment: { PATH: '/tmp/stand-in/bin:/usr/bin' },
      fileExists: exists(['/usr/bin/npm', '/tmp/stand-in/bin/npm']),
    }),
    '/tmp/stand-in/bin/npm',
  );
  assert.throws(() => programOnPath('bin/npm', { platform: 'linux', environment: {}, fileExists: exists([]) }), /a bare program name/);
});
