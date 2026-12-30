// Goal: the wizard's two ways to a new site run the manager the person chose and no other, so a computer with Node and
// pnpm or Bun, and no npm, can make one; and what a template leaves for another manager is gone before the install.
// Method: the real handlers, with a stand-in for every manager first on PATH (a program that writes down how it was
// called, and scaffolds or installs in a folder as the real one does), so nothing is downloaded.
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { test } from 'node:test';
import { registerProjectHandlers } from '#dist/electron/handlers/projectHandlers.js';
import { createIpcRegistrar } from '#dist/electron/lib/ipcRegistrar.js';
import { setToolPathHome } from '#dist/electron/lib/nodeTools.js';
import { detectPackageManager, installArguments } from '#dist/electron/project/packageManager.js';
import { CREATE_PACKAGE_MANAGERS, PACKAGE_MANAGERS, type CreatePackageManager } from '#dist/shared/properties/packageManager.js';
import { jsLiteral } from '../../helpers/codeLiteral.js';
import { standInLaunchers } from '../../helpers/packagesStandIn.ts';

const OWN_LOCKFILE: Readonly<Record<CreatePackageManager, string>> = { npm: 'package-lock.json', pnpm: 'pnpm-lock.yaml', bun: 'bun.lock' };

// `create <template> <folder>` leaves a template with npm's lockfile, as create-lumos does; `install` its own lockfile.
const program = (name: string, log: string): string => `const fs = require('fs');
const path = require('path');
const args = process.argv.slice(2);
if (args[0] === '--version') { console.log('1.0.0'); process.exit(0); }
fs.appendFileSync(${jsLiteral(log)}, JSON.stringify([${jsLiteral(name)}, ...args]) + '\\n');
if (args[0] === 'create') {
  const folder = path.resolve(args[2]);
  fs.mkdirSync(folder, { recursive: true });
  fs.writeFileSync(path.join(folder, 'package.json'), JSON.stringify({ name: 'template', packageManager: 'yarn@4.0.0' }));
  fs.writeFileSync(path.join(folder, 'package-lock.json'), '{}');
} else {
  fs.writeFileSync(${jsLiteral(OWN_LOCKFILE)}[${jsLiteral(name)}], '');
}
`;

function computer(context: { after: (run: () => void) => void }) {
  const folder = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-create-')));
  const bin = path.join(folder, 'bin');
  const log = path.join(folder, 'calls.txt');
  fs.mkdirSync(bin);
  for (const name of PACKAGE_MANAGERS) {
    for (const launcher of standInLaunchers(name, program(name, log), process.platform, process.execPath)) {
      fs.writeFileSync(path.join(bin, launcher.file), launcher.text, { mode: 0o755 });
    }
  }
  const before = process.env['PATH'];
  process.env['PATH'] = `${bin}${path.delimiter}${before ?? ''}`;
  setToolPathHome(folder);
  context.after(() => {
    process.env['PATH'] = before;
    fs.rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  });
  const handlers = new Map<string, (...args: never[]) => unknown>();
  const said: string[] = [];
  registerProjectHandlers({
    ipcMain: { handle: createIpcRegistrar({ handle: (channel, handler) => handlers.set(channel, handler) }) },
    send: (channel: string, payload: unknown) => {
      if (channel === 'create:log') {
        said.push(String(payload));
      }
    },
    showOpenDialog: () => Promise.reject(new Error('No dialog is opened')),
  });
  const run = async (channel: string, input: unknown): Promise<void> => {
    const handler = handlers.get(channel);
    assert.ok(handler !== undefined, channel);
    await Reflect.apply(handler, undefined, [{}, input]);
  };
  const calls = (): readonly unknown[] =>
    fs
      .readFileSync(log, 'utf8')
      .trim()
      .split('\n')
      .map((line): unknown => JSON.parse(line));
  return { folder, run, calls, said };
}

const ASTRO_FLAGS = ['--template', 'basics', '--no-install', '--no-git', '--no-ai', '--skip-houston', '--yes'];

for (const manager of CREATE_PACKAGE_MANAGERS) {
  // npm's lists are what they always were; `--` is npm's alone.
  const astro = manager === 'npm' ? ['create', 'astro@latest', '.', '--', ...ASTRO_FLAGS] : ['create', 'astro@latest', '.', ...ASTRO_FLAGS];
  const lumos = (name: string): readonly string[] => ['create', 'lumos@latest', name, ...(manager === 'npm' ? ['--yes', '--'] : []), '--no-install'];

  test(`${manager}: a new Astro project and a starter site are both made by ${manager} alone`, async (context) => {
    const { folder, run, calls, said } = computer(context);
    const install = [manager, ...installArguments(manager)];
    await run('project:createAstro', { parentPath: folder, name: 'blank', template: 'basics', packageManager: manager, git: false });
    assert.deepEqual(calls(), [[manager, ...astro], install]);
    assert.ok(said.join('').startsWith(`> ${manager} ${astro.join(' ')}\n`), 'the log names the command that ran');
    await run('project:createStarter', { parentPath: folder, name: 'started', packageManager: manager });
    assert.deepEqual(calls().slice(2), [[manager, ...lumos('started')], install]);
    for (const name of ['blank', 'started']) {
      const site = path.join(folder, name);
      assert.equal(detectPackageManager(site), manager);
      const lockfiles = fs.readdirSync(site).filter((file) => Object.values(OWN_LOCKFILE).includes(file));
      assert.deepEqual(lockfiles, [OWN_LOCKFILE[manager]]);
    }
  });
}
