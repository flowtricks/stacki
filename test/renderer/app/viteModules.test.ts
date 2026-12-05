// Goal: renderer startup dependencies must be browser ES modules in development.
// Production bundling and CommonJS test bundles can hide invalid named imports.
// Methodology: transform the real entry modules with Vite, then link and evaluate
// their complete shared dependency graph with the native ES module loader.

import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, posix } from 'node:path';
import { test } from 'node:test';
import { SourceTextModule } from 'node:vm';
import { createServer, normalizePath, type ViteDevServer } from 'vite';

// A bound on the walk, not a budget on the graph. The loader caches each module once, so the
// walk ends on its own; this cap only turns a resolver that loops (a url that changes on every
// request) into a failure instead of a hang. It was once a budget pinned a little above the graph
// (32 at first, 200 after more than twenty raises) and pushed contract modules to be merged or
// split to fit; the graph is 200 modules in development and one bundle in production, so its count costs
// users nothing. Startup cost is held where it is felt: startupCriticalPath.test.js keeps heavy
// modules out of the first bundle. Set ten times the graph or more; never pin it to the current size.
const MODULES_MAX = 5_000;
// Repository paths; the dev server serves each at `/<path>`.
const ENTRY_MODULES: ReadonlyArray<{ readonly file: string; readonly exportName: string }> = [
  { file: 'src/lib/cleanError.ts', exportName: 'cleanError' },
  { file: 'src/ipc/bridge.ts', exportName: 'scanProject' },
  { file: 'src/editor/dataSuggest.ts', exportName: 'dataTree' },
  { file: 'src/editor/loopBindings.ts', exportName: 'renamedLoopVar' },
  { file: 'src/editor/pagePersistence.ts', exportName: 'createPageSaver' },
];

test('Vite development modules link the renderer contract dependencies', async () => {
  const cacheDirectory = await mkdtemp(join(tmpdir(), 'stacki-vite-modules-'));
  const server = await createServer({
    cacheDir: cacheDirectory,
    // Vite's own API: `watch: null` turns the file watcher off, where undefined would
    // start the default one.
    // eslint-disable-next-line stacki/no-null -- Vite's documented value for "no watcher".
    server: { middlewareMode: true, hmr: false, watch: null },
    logLevel: 'silent',
  });
  try {
    // Vite names a file outside the project as `/@fs/` and the file's normalized path (forward slashes, the drive
    // letter kept on Windows: `/@fs/C:/…`), joined the way its import analysis joins them. Gluing `/@fs` to the
    // platform's own spelling only matched where paths start with `/`, so on Windows every package fell outside the
    // graph and the link stalled.
    const loadModule = createModuleLoader(server, posix.join('/@fs/', normalizePath(server.config.cacheDir), 'deps/'));
    for (const entry of ENTRY_MODULES) {
      const module = await loadModule(`/${entry.file}`);
      await module.link(loadModule);
      await module.evaluate({ timeout: 1_000, breakOnSigint: false });
      assert.equal(module.status, 'evaluated', `${entry.file} must run before React mounts`);
      const namespace: unknown = module.namespace;
      assert.ok(typeof namespace === 'object');
      assert.ok(namespace);
      const exported: unknown = Reflect.get(namespace, entry.exportName);
      assert.equal(typeof exported, 'function', `${entry.file} keeps its public API`);
    }
  } finally {
    await server.close();
    await rm(cacheDirectory, { recursive: true, force: true });
  }
});

// The graph is the renderer's own modules and the packages they import (the template parsers read code with
// @lezer/javascript), which Vite serves pre-bundled from its cache's deps folder as browser ES modules.
function createModuleLoader(server: ViteDevServer, dependencies: string): (url: string) => Promise<SourceTextModule> {
  // One bounded cache preserves module identity when contract imports overlap.
  const modules = new Map<string, Promise<SourceTextModule>>();
  return (url) => {
    // A url outside the graph fails the link. vm's link may then stall rather than throw, and the suite is cancelled.
    if (!/^\/(?:src|shared)\//.test(url)) {
      assert.ok(url.startsWith(dependencies), `Only the renderer's modules and Vite's pre-bundled packages belong to this graph: ${url}`);
    }
    const existing = modules.get(url);
    if (existing) {
      return existing;
    }
    assert.ok(modules.size < MODULES_MAX, `Contract graph exceeds ${MODULES_MAX} modules`);
    const pending = createModuleLoaderTransform(server, url);
    modules.set(url, pending);
    return pending;
  };
}

async function createModuleLoaderTransform(server: ViteDevServer, url: string): Promise<SourceTextModule> {
  const transformed = await server.transformRequest(url);
  assert.ok(transformed, `Vite must serve ${url}`);
  assert.ok(transformed.code.length > 0, `${url} must contain executable JavaScript`);
  return new SourceTextModule(transformed.code, { identifier: url });
}
