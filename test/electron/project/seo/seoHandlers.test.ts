// Goal: Desktop's nine channels reach the shared service for the open project only, accept only requests the
// channel parsers accept, and tell the app about each write. Method: register the real handlers on a stand-in
// registrar that parses each payload as the app's registrar does, then drive them over a temporary project.
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import test from 'node:test';
import { registerSeoHandlers } from '#dist/electron/handlers/seoHandlers.js';
import { createIpcRegistrar } from '#dist/electron/lib/ipcRegistrar.js';
import { parseSeoChanged, parseSeoResult, parseSeoSourceText, parseSeoState } from '#dist/shared/properties/seo/seoContract.js';
import { seoProject } from '../../../helpers/seoProject.ts';

// The app's own registrar, over a stand-in for Electron's: it parses every payload before the handler sees it.
function desktop(openRoot: string, devServer: () => { readonly url: string; readonly projectPath: string } | undefined = () => undefined) {
  const handlers = new Map<string, (...args: never[]) => unknown>();
  const written: (string | undefined)[] = [];
  const electron: Parameters<typeof createIpcRegistrar>[0] = {
    handle: (channel, listener) => {
      handlers.set(channel, listener);
    },
  };
  registerSeoHandlers(
    {
      ipcMain: { handle: createIpcRegistrar(electron) },
      assertInProject: (file: string) => {
        assert.ok(file.startsWith(openRoot + path.sep), 'outside the open project');
        return file;
      },
      noteAppWrite: (file?: string) => written.push(file),
    },
    {
      devServer: () => {
        const server = devServer();
        return server === undefined ? undefined : { ...server, proc: undefined, external: true };
      },
    },
  );
  const call = async (channel: string, payload: unknown): Promise<unknown> => {
    const handler = handlers.get(channel);
    assert.ok(handler !== undefined, channel);
    // The registrar's listener takes Electron's event first, which these handlers never read.
    return Reflect.apply(handler, undefined, [{}, payload]);
  };
  return { call, written, channels: [...handlers.keys()] };
}

test('the channels read, change, undo and save the open project, and no other', async () => {
  const root = seoProject({ 'public/robots.txt': 'User-agent: *\nAllow: /\n' });
  const other = seoProject({ 'public/robots.txt': 'untouched\n' });
  const app = desktop(root);
  assert.deepEqual(
    app.channels.sort(),
    ['seo:build', 'seo:cancelBuild', 'seo:change', 'seo:generated', 'seo:readSource', 'seo:read', 'seo:revert', 'seo:saveSource', 'seo:setUp'].sort(),
  );
  const state = parseSeoState(await app.call('seo:read', { projectPath: root, request: { target: 'robots' } }));
  const changed = parseSeoResult(
    await app.call('seo:change', {
      projectPath: root,
      request: { target: 'robots', revision: state.revision, dryRun: false, edit: { op: 'add-rule', group: 0, kind: 'disallow', path: '/x' } },
    }),
    parseSeoChanged,
  );
  assert.ok(changed.ok);
  assert.deepEqual(app.written, [path.join(root, 'public/robots.txt')]);
  await app.call('seo:revert', { projectPath: root, request: { token: changed.value.undo, direction: 'undo' } });
  assert.equal(fs.readFileSync(path.join(root, 'public/robots.txt'), 'utf8'), 'User-agent: *\nAllow: /\n');
  const source = parseSeoResult(
    await app.call('seo:readSource', { projectPath: root, request: { target: 'robots', file: 'public/robots.txt' } }),
    parseSeoSourceText,
  );
  assert.ok(source.ok && source.value.writable);
  await assert.rejects(app.call('seo:read', { projectPath: other, request: { target: 'robots' } }));
  await assert.rejects(app.call('seo:change', { projectPath: root, request: { target: 'robots', revision: 'x', edit: {} } }));
  await assert.rejects(app.call('seo:readSource', { projectPath: root, request: { target: 'robots', file: '../secrets' } }));
  assert.equal(fs.readFileSync(path.join(other, 'public/robots.txt'), 'utf8'), 'untouched\n');
});

test('a failed install through Desktop restores the manifest and lockfile, with install scripts blocked', async () => {
  const { installPackage } = await import('#dist/electron/project/seo/seoInstall.js');
  const root = seoProject({ 'package.json': '{"name":"a"}\n', 'package-lock.json': '{"lock":1}\n' });
  const calls: string[][] = [];
  const environments: Readonly<Record<string, string>>[] = [];
  const result = await installPackage(root, { name: '@astrojs/sitemap', version: undefined }, async (program, args, cwd, _onLog, options) => {
    assert.equal(program, 'npm');
    calls.push([...args]);
    environments.push(options.env);
    if (calls.length === 1) {
      fs.writeFileSync(path.join(cwd, 'package.json'), 'half written');
      fs.writeFileSync(path.join(cwd, 'package-lock.json'), 'half written');
      throw new Error('offline');
    }
    return '';
  });
  assert.equal(result.ok, false);
  assert.equal(fs.readFileSync(path.join(root, 'package.json'), 'utf8'), '{"name":"a"}\n');
  assert.equal(fs.readFileSync(path.join(root, 'package-lock.json'), 'utf8'), '{"lock":1}\n');
  assert.deepEqual(calls[0], ['install', '@astrojs/sitemap', '--save-prod', '--no-audit', '--no-fund', '--ignore-scripts']);
  // The `^` range is asked for in npm's variable: on the command line cmd.exe would drop it on Windows.
  assert.deepEqual(environments[0], { npm_config_save_prefix: '^' });
  // node_modules is put back in line with the restored files, scripts still blocked.
  assert.deepEqual(calls[1], ['install', '--prefer-offline', '--no-audit', '--no-fund', '--ignore-scripts']);
  await assert.rejects(installPackage(root, { name: 'left-pad', version: undefined }, async () => ''));
});

test('what code makes is asked only of the open project’s own preview, on this computer', async (context) => {
  const http = await import('node:http');
  const { parseGeneratedReply } = await import('#dist/shared/properties/seo/seoGenerated.js');
  const root = seoProject({ 'src/pages/robots.txt.ts': 'export const GET = () => new Response("");\n' });
  const other = seoProject({});
  const asked: string[] = [];
  const server = http.createServer((request, response) => {
    asked.push(request.url ?? '');
    response.writeHead(200, { 'content-type': 'text/plain' });
    response.end('User-agent: *\nDisallow: /x\n');
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  context.after(() => server.close());
  const address = server.address();
  const port = typeof address === 'object' && address !== null ? address.port : 0;
  let running = { url: `http://127.0.0.1:${port}`, projectPath: root };
  const app = desktop(root, () => running);
  const own = parseGeneratedReply(await app.call('seo:generated', { projectPath: root, request: { target: 'robots' } }));
  assert.equal(own.result?.files[0]?.text, 'User-agent: *\nDisallow: /x\n');
  // The preview running is another project's: it is not asked.
  running = { url: `http://127.0.0.1:${port}`, projectPath: other };
  const elsewhere = parseGeneratedReply(await app.call('seo:generated', { projectPath: root, request: { target: 'robots' } }));
  assert.equal(elsewhere.problem, 'stopped');
  // A preview open on the local network is asked on this computer, at its port, never at the network address.
  running = { url: `http://192.168.1.20:${port}`, projectPath: root };
  const network = parseGeneratedReply(await app.call('seo:generated', { projectPath: root, request: { target: 'robots' } }));
  assert.equal(network.result?.files[0]?.text, 'User-agent: *\nDisallow: /x\n');
  assert.equal(asked.length, 2);
  assert.deepEqual(await app.call('seo:cancelBuild', { projectPath: root }), { ok: true });
  await assert.rejects(app.call('seo:generated', { projectPath: root, request: { target: 'humans' } }));
});
