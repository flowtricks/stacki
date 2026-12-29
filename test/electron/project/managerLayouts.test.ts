// Goal: what Stacki reads from an installed project is the same whichever way it was installed: with pnpm (strict), with
// Bun in both its layouts, and in a pnpm or Bun workspace, where a package is a link, or is at the workspace's root and
// not beside the site. For each layout: the installed Astro, a formatter and its program, a font package with its
// families, a lint tool, a component package's files, and the check that runs on every open, through a `git pull` that
// moves a direct package to a new version and the install that follows.
// Method: the real pnpm and the real Bun (test/helpers/pnpmSite.ts, bunSite.ts) install small packages from a registry on
// this computer; the pull is the project's own lockfile and package.json put back to a later install's.
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { test } from 'node:test';
import { installedAstro } from '#dist/electron/lib/installedAstro.js';
import { resolveImportPath } from '#dist/electron/properties/importPaths.js';
import { packageComponentFiles, packageComponentImport, packageComponentPath, readPackageSource } from '#dist/electron/lib/componentSources.js';
import { listProjectAssets } from '#dist/electron/project/assetFiles.js';
import { checkDependencies } from '#dist/electron/project/dependencies/dependencyCheck.js';
import { packageFontsOf } from '#dist/electron/project/fonts/fontPackages.js';
import { installedVersion } from '#dist/electron/project/formatting/formatterFacts.js';
import { binEntry } from '#dist/electron/project/formatting/formatRunner.js';
import { detectPackageManager, installArguments } from '#dist/electron/project/packageManager.js';
import { runCreateCommand } from '#dist/electron/project/starter.js';
import { FORMATTERS } from '#dist/shared/properties/formatting/formatterRegistry.js';
import { bunSite } from '../../helpers/bunSite.ts';
import { pnpmSite, type FixtureLibrary } from '../../helpers/pnpmSite.ts';

type Context = { readonly after: (run: () => void) => void };
type Manager = 'pnpm' | 'bun';

const LIBRARY: FixtureLibrary = {
  astro: { '7.1.0': {} },
  prettier: { '3.6.0': { manifest: { bin: { prettier: './bin.js' } }, files: { 'bin.js': '#!/usr/bin/env node\n' } } },
  '@fontsource/inter': { '5.0.0': { files: { 'index.css': "@font-face { font-family: 'Inter'; font-weight: 400; }\n" } } },
  'ui-kit': { '1.0.0': { files: { 'components/Card.astro': '<div>Card</div>\n' } } },
  'tiny-lib': { '1.0.0': {}, '1.1.0': {} },
  '@scope/tool': { '1.0.0': {}, '1.1.0': {} },
};
const DEPENDENCIES = {
  astro: '7.1.0',
  prettier: '3.6.0',
  '@fontsource/inter': '5.0.0',
  'ui-kit': '1.0.0',
  'tiny-lib': '1.0.0',
  '@scope/tool': '1.0.0',
};
const SOURCES = JSON.stringify({ version: 1, sources: [{ kind: 'package', package: 'ui-kit', directory: 'components', importPrefix: 'ui-kit/' }] });
const member = (versions: Readonly<Record<string, string>>): string => JSON.stringify({ name: 'web', dependencies: { ...DEPENDENCIES, ...versions } });

interface Site {
  readonly manager: Manager;
  /** The project Stacki opens. */
  readonly project: string;
  /** The folder with the lockfile. */
  readonly root: string;
}

const LAYOUTS: Readonly<Record<string, (context: Context) => Promise<Site>>> = {
  pnpm: async (context) => {
    const { root } = await pnpmSite(context, { library: LIBRARY, manifest: { name: 'web', dependencies: DEPENDENCIES } });
    return { manager: 'pnpm', project: root, root };
  },
  'pnpm workspace': async (context) => {
    const { root } = await pnpmSite(context, {
      library: LIBRARY,
      manifest: {},
      files: { 'pnpm-workspace.yaml': 'packages:\n  - apps/*\n', 'apps/web/package.json': member({}) },
    });
    return { manager: 'pnpm', project: path.join(root, 'apps', 'web'), root };
  },
  ...Object.fromEntries(
    (['hoisted', 'isolated'] as const).flatMap((layout) => [
      [
        `Bun ${layout}`,
        async (context: Context): Promise<Site> => {
          const { root } = await bunSite(context, { layout, library: LIBRARY, manifest: { name: 'web', dependencies: DEPENDENCIES } });
          return { manager: 'bun', project: root, root };
        },
      ],
      [
        `Bun ${layout} workspace`,
        async (context: Context): Promise<Site> => {
          const { root } = await bunSite(context, {
            layout,
            library: LIBRARY,
            manifest: { workspaces: ['apps/*'], dependencies: { 'tiny-lib': '1.0.0' } },
            files: { 'apps/web/package.json': member({}) },
          });
          return { manager: 'bun', project: path.join(root, 'apps', 'web'), root };
        },
      ],
    ]),
  ),
};

test('Bun hoisted workspace: a copy Bun leaves behind does not ask for an install that would change nothing', async (context) => {
  const { root } = await bunSite(context, {
    layout: 'hoisted',
    library: LIBRARY,
    manifest: { workspaces: ['apps/*'], dependencies: { 'tiny-lib': '1.0.0' } },
    files: { 'apps/web/package.json': member({ 'tiny-lib': '1.1.0' }) },
  });
  const project = path.join(root, 'apps', 'web');
  assert.deepEqual(checkDependencies(project, 'bun'), { kind: 'ready' }, 'the member’s own version is read from its own entry');
  fs.writeFileSync(path.join(project, 'package.json'), member({}));
  await runCreateCommand('bun', installArguments('bun'), project);
  assert.deepEqual(checkDependencies(project, 'bun'), { kind: 'ready' });
});

for (const [name, make] of Object.entries(LAYOUTS)) {
  test(`${name}: everything read from the installed packages`, async (context) => {
    const { manager, project } = await make(context);
    fs.mkdirSync(path.join(project, '.stacki'), { recursive: true });
    fs.writeFileSync(path.join(project, '.stacki', 'component-sources.json'), SOURCES);
    assert.equal(detectPackageManager(project), manager);
    assert.equal(installedAstro(project), '7.1.0');
    assert.equal((await listProjectAssets(project)).astroVersion, '7.1.0', 'the asset listing names it for the renderer');
    assert.equal(installedVersion(project, 'prettier'), '3.6.0');
    const prettier = FORMATTERS.prettier.runners[0];
    assert.ok(prettier !== undefined);
    const entry = binEntry(project, prettier);
    assert.ok(entry !== undefined && fs.existsSync(entry), 'the formatter’s program is found');
    const font = packageFontsOf(project).packages.find((each) => each.name === '@fontsource/inter');
    assert.equal(font?.installed, true);
    assert.deepEqual(
      font.families.map((family) => family.family),
      ['Inter'],
    );
    const card = 'node_modules/ui-kit/components/Card.astro';
    assert.deepEqual(packageComponentFiles(project), [card]);
    assert.equal(readPackageSource(project, card), '<div>Card</div>\n');
    // The scan and an import name the same file, one that is there to open wherever the package was installed.
    const opened = packageComponentPath(project, card);
    assert.equal(fs.readFileSync(opened, 'utf8'), '<div>Card</div>\n');
    assert.equal(resolveImportPath(project, path.join(project, 'src', 'pages', 'index.astro'), 'ui-kit/Card.astro'), opened);
    assert.equal(packageComponentImport(project, opened), 'ui-kit/Card.astro');
  });

  test(`${name}: a pulled lockfile is noticed, installed and then up to date`, async (context) => {
    const { manager, project, root } = await make(context);
    assert.deepEqual(checkDependencies(project, manager), { kind: 'ready' });
    const lockfile = path.join(root, manager === 'pnpm' ? 'pnpm-lock.yaml' : 'bun.lock');
    const manifest = path.join(project, 'package.json');
    const older = { lock: fs.readFileSync(lockfile, 'utf8'), manifest: fs.readFileSync(manifest, 'utf8') };
    // Stacki's own install, whose runner sets CI: pnpm then refuses a lockfile behind package.json unless told not to.
    const install = (): Promise<string> => runCreateCommand(manager, installArguments(manager), project);
    fs.writeFileSync(manifest, member({ 'tiny-lib': '1.1.0', '@scope/tool': '1.1.0' }));
    await install();
    assert.deepEqual(checkDependencies(project, manager), { kind: 'ready' }, 'the install brought both up to date');
    const newer = { lock: fs.readFileSync(lockfile, 'utf8'), manifest: fs.readFileSync(manifest, 'utf8') };
    // Another computer, with the older versions installed from nothing; then the pull, over what it has.
    for (const folder of new Set([root, project])) {
      fs.rmSync(path.join(folder, 'node_modules'), { recursive: true, force: true });
    }
    fs.writeFileSync(lockfile, older.lock);
    fs.writeFileSync(manifest, older.manifest);
    await install();
    assert.deepEqual(checkDependencies(project, manager), { kind: 'ready' });
    fs.writeFileSync(lockfile, newer.lock);
    fs.writeFileSync(manifest, newer.manifest);
    assert.deepEqual(checkDependencies(project, manager), { kind: 'needs-install', need: 'outdated', first: 'tiny-lib' });
    await install();
    assert.deepEqual(checkDependencies(project, manager), { kind: 'ready' });
  });
}
