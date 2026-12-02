// Goal: Desktop's six channels reach the shared service for the open project only, accept only requests the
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
function desktop(openRoot: string) {
  const handlers = new Map<string, (...args: never[]) => unknown>();
  const written: (string | undefined)[] = [];
  const electron: Parameters<typeof createIpcRegistrar>[0] = {
    handle: (channel, listener) => {
      handlers.set(channel, listener);
    },
  };
  registerSeoHandlers({
    ipcMain: { handle: createIpcRegistrar(electron) },
    assertInProject: (file: string) => {
      assert.ok(file.startsWith(openRoot + path.sep), 'outside the open project');
      return file;
    },
    noteAppWrite: (file?: string) => written.push(file),
  });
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
  assert.deepEqual(app.channels.sort(), ['seo:change', 'seo:readSource', 'seo:read', 'seo:revert', 'seo:saveSource', 'seo:setUp'].sort());
  const state = parseSeoState(await app.call('seo:read', { projectPath: root, request: { target: 'robots' } }));
  const changed = parseSeoResult(
    await app.call('seo:change', {
      projectPath: root,
      request: { target: 'robots', revision: state.revision, edit: { op: 'add-rule', group: 0, kind: 'disallow', path: '/x' } },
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
  const result = await installPackage(root, '@astrojs/sitemap', async (program, args, cwd) => {
    assert.equal(program, 'npm');
    calls.push([...args]);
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
  assert.deepEqual(calls[0], ['install', '@astrojs/sitemap', '--save-prod', '--save-prefix=^', '--no-audit', '--no-fund', '--ignore-scripts']);
  // node_modules is put back in line with the restored files, scripts still blocked.
  assert.deepEqual(calls[1], ['install', '--prefer-offline', '--no-audit', '--no-fund', '--ignore-scripts']);
  await assert.rejects(installPackage(root, 'left-pad', async () => ''));
});
