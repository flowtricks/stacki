// Goal: the preview hears of an install run in a terminal with pnpm or Bun, whose packages a running dev server never
// loads: after a `git pull` the lockfile is already the new one, Bun leaves no file that says it is done, and in a
// workspace everything an install writes is at the workspace's root. An install that changes nothing is not reported.
// Method: the real watcher over sites the real managers install from a registry on this computer. The pull is an earlier
// lockfile and package.json put back before the watcher starts, so nothing but the install can be what it reports. Every
// wait is bounded and on the state read.
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { test } from 'node:test';
import { packagesStamp } from '#dist/electron/preview/packagesStamp.js';
import { watchRestartTriggers } from '#dist/electron/preview/restartWatcher.js';
import { detectPackageManager } from '#dist/electron/project/packageManager.js';
import type { DevProjectChange } from '#dist/shared/ipc/devServerControl.js';
import { BUN_LAYOUTS, bunSite, type BunLayout } from '../../helpers/bunSite.ts';
import { pnpmSite, type FixtureLibrary } from '../../helpers/pnpmSite.ts';
import { waitFor } from '../../helpers/waitFor.js';

type Context = { readonly after: (run: () => void) => void };
type Shape = 'site' | 'workspace';

const VERSIONS = { '1.0.0': {}, '1.1.0': {} };
const LIBRARY: FixtureLibrary = { 'tiny-lib': VERSIONS, '@scope/tool': VERSIONS };
const PACKAGES = ['tiny-lib', '@scope/tool'] as const;

interface Site {
  readonly root: string;
  readonly project: string;
  readonly lockfile: string;
  readonly install: () => Promise<string>;
}

const manifestOf = (name: string, version: string): string => JSON.stringify({ name: 'web', dependencies: { [name]: version } });

async function pnpm(context: Context, shape: Shape, name: string): Promise<Site> {
  const workspace = shape === 'workspace';
  const site = await pnpmSite(context, {
    library: LIBRARY,
    manifest: workspace ? {} : { name: 'web', dependencies: { [name]: '1.0.0' } },
    files: workspace ? { 'pnpm-workspace.yaml': 'packages:\n  - apps/*\n', 'apps/web/package.json': manifestOf(name, '1.0.0') } : {},
  });
  return {
    root: site.root,
    project: workspace ? path.join(site.root, 'apps', 'web') : site.root,
    lockfile: 'pnpm-lock.yaml',
    install: () => site.pnpm(['install', '--no-frozen-lockfile']),
  };
}

async function bun(context: Context, shape: Shape, name: string, layout: BunLayout): Promise<Site> {
  const workspace = shape === 'workspace';
  const site = await bunSite(context, {
    layout,
    library: LIBRARY,
    manifest: workspace ? { workspaces: ['apps/*'] } : { name: 'web', dependencies: { [name]: '1.0.0' } },
    files: workspace ? { 'apps/web/package.json': manifestOf(name, '1.0.0') } : {},
  });
  return { root: site.root, project: workspace ? path.join(site.root, 'apps', 'web') : site.root, lockfile: 'bun.lock', install: () => site.bun(['install']) };
}

const MAKERS: Readonly<Record<string, (context: Context, shape: Shape, name: string) => Promise<Site>>> = {
  pnpm,
  'Bun hoisted': (context, shape, name) => bun(context, shape, name, 'hoisted'),
  'Bun isolated': (context, shape, name) => bun(context, shape, name, 'isolated'),
};

for (const [manager, make] of Object.entries(MAKERS)) {
  for (const shape of ['site', 'workspace'] as const) {
    for (const name of PACKAGES) {
      test(`${manager} ${shape}: the install after a pull that moved ${name} is reported`, async (context) => {
        const { root, project, lockfile, install } = await make(context, shape, name);
        const lock = path.join(root, lockfile);
        const manifest = path.join(project, 'package.json');
        // The newer lockfile, as the pull brings it, then the older packages back in place.
        const older = { lock: fs.readFileSync(lock, 'utf8'), manifest: fs.readFileSync(manifest, 'utf8') };
        fs.writeFileSync(manifest, manifestOf(name, '1.1.0'));
        await install();
        const newer = { lock: fs.readFileSync(lock, 'utf8'), manifest: fs.readFileSync(manifest, 'utf8') };
        fs.writeFileSync(lock, older.lock);
        fs.writeFileSync(manifest, older.manifest);
        await install();
        fs.writeFileSync(lock, newer.lock);
        fs.writeFileSync(manifest, newer.manifest);

        const sent: DevProjectChange[] = [];
        const watch = watchRestartTriggers({ projectPath: project, manager: detectPackageManager(project), send: (_channel, payload) => sent.push(payload) });
        context.after(() => watch.close());
        await install();
        await waitFor({
          what: 'the install reported as a dependency change',
          read: () => sent.some((change) => change.kind === 'trigger' && change.triggers.includes('dependencies')),
          until: (seen: boolean) => seen,
        });
      });
    }
  }
}

for (const layout of BUN_LAYOUTS) {
  test(`Bun ${layout}: an install that changes nothing leaves the same stamp, and Stacki's own cache is not in it`, async (context) => {
    const { root, install } = await bun(context, 'site', 'tiny-lib', layout);
    const packages = path.join(root, 'node_modules');
    const before = packagesStamp(packages);
    await install();
    fs.mkdirSync(path.join(packages, '.avb'), { recursive: true });
    assert.equal(packagesStamp(packages), before);
    fs.rmSync(path.join(packages, 'tiny-lib'), { recursive: true });
    assert.notEqual(packagesStamp(packages), before, 'a package that goes is a change');
  });
}
