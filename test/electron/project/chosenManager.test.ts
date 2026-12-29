// Goal: a new site carries only what names the manager the person chose, whatever the template or repository was used
// with, so Stacki detects that manager afterwards and neither npm nor pnpm refuses the project over a field naming the
// other; and nothing that is the person's own is taken out.
// Method: small site folders in the temporary folder, as a template leaves them, read back after keepChosenManager and
// asked for their manager with the app's own detection.
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { test } from 'node:test';
import { keepChosenManager } from '#dist/electron/project/chosenManager.js';
import { isRenameTextCandidate } from '#dist/electron/project/pageRenameInventory.js';
import { detectPackageManager } from '#dist/electron/project/packageManager.js';
import { CREATE_PACKAGE_MANAGERS, LOCKFILES_BY_MANAGER, PROJECT_LOCKFILES } from '#dist/shared/properties/packageManager.js';

type Context = { readonly after: (run: () => void) => void };

function site(context: Context, files: Readonly<Record<string, string>>): string {
  const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-chosen-')));
  context.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.mkdirSync(path.join(root, '.git'));
  for (const [name, text] of Object.entries(files)) {
    fs.writeFileSync(path.join(root, name), text);
  }
  return root;
}

const LOCKS = Object.fromEntries(PROJECT_LOCKFILES.map((name) => [name, 'x']));

for (const manager of CREATE_PACKAGE_MANAGERS) {
  test(`a site made with ${manager} from a template that names every manager is a ${manager} site`, (context) => {
    const other = manager === 'pnpm' ? 'npm@11.0.0' : 'pnpm@11.0.0';
    const root = site(context, {
      ...LOCKS,
      'pnpm-workspace.yaml': 'onlyBuiltDependencies:\n  - esbuild\n',
      'package.json': `${JSON.stringify({ name: 'template', packageManager: other, scripts: { dev: 'astro dev' } }, null, 4)}\n`,
    });
    keepChosenManager(root, manager);
    assert.equal(detectPackageManager(root), manager);
    assert.deepEqual(
      fs.readdirSync(root).filter((name) => PROJECT_LOCKFILES.includes(name)),
      [...LOCKFILES_BY_MANAGER[manager]].sort(),
    );
    assert.equal(fs.existsSync(path.join(root, 'pnpm-workspace.yaml')), manager === 'pnpm');
    assert.equal(
      fs.readFileSync(path.join(root, 'package.json'), 'utf8'),
      `${JSON.stringify({ name: 'template', scripts: { dev: 'astro dev' } }, null, 4)}\n`,
      'only the field goes; the order and the indentation stay',
    );
  });
}

test('a field that names the chosen manager stays, and so does every byte of the file', (context) => {
  const text = '{"name":"site","packageManager":"bun@1.5.0","devEngines":{"packageManager":{"name":"bun"},"runtime":{"name":"node"}}}';
  const root = site(context, { 'package.json': text });
  keepChosenManager(root, 'bun');
  assert.equal(fs.readFileSync(path.join(root, 'package.json'), 'utf8'), text);
});

test('devEngines loses only the other manager; its other engines stay', (context) => {
  const root = site(context, {
    'package.json': JSON.stringify({ devEngines: { packageManager: [{ name: 'pnpm' }, { name: 'bun' }], runtime: { name: 'node' } } }),
  });
  keepChosenManager(root, 'bun');
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')), {
    devEngines: { runtime: { name: 'node' }, packageManager: [{ name: 'bun' }] },
  });
  const only = site(context, { 'package.json': JSON.stringify({ name: 'a', devEngines: { packageManager: { name: 'pnpm' } } }) });
  keepChosenManager(only, 'npm');
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(only, 'package.json'), 'utf8')), { name: 'a' });
});

test('a workspace file that lists packages or a catalog is the person’s to carry over, and an unreadable one is left', (context) => {
  for (const text of ['packages:\n  - apps/*\n', 'catalog:\n  astro: ^7.0.0\n', 'a: [\n']) {
    const root = site(context, { 'pnpm-workspace.yaml': text, 'package.json': '{ not json' });
    keepChosenManager(root, 'bun');
    assert.equal(fs.readFileSync(path.join(root, 'pnpm-workspace.yaml'), 'utf8'), text);
    assert.equal(fs.readFileSync(path.join(root, 'package.json'), 'utf8'), '{ not json');
  }
});

// A rename rewrites text that mentions a page's address; a lockfile is the manager's, and one changed character breaks it.
test('a page rename never rewrites any manager’s lockfile, at the root or in a workspace', () => {
  for (const name of PROJECT_LOCKFILES) {
    assert.equal(isRenameTextCandidate(name), false, name);
    assert.equal(isRenameTextCandidate(`apps/web/${name}`), false, name);
  }
  assert.equal(isRenameTextCandidate('src/pages/index.astro'), true);
});
