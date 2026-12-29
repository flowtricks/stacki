// Goal: watching a project can never take the app down or stop it opening. A folder the system
// cannot watch (missing, unreadable, over the watcher limit) is reported on the handle and the
// rest is still watched; a watcher that fails while running (its folder removed, handles run
// out) is closed, not thrown as an uncaught `error` event; a project whose astro.config moves
// `srcDir` is watched where its pages really are. A lint tool's config at the root, or
// `.stacki/audits.json`, edited outside Stacki is announced by name so the Audits panel follows
// it without a restart; other root files and the app's own writes are not.
// Method: `watchProject` runs with an injected `watch` that records what it was asked to watch
// and can throw on creation or emit `error` afterwards, over generated projects in a temporary folder.
import assert from 'node:assert/strict';
import test from 'node:test';
import { EventEmitter } from 'node:events';
import * as path from 'node:path';
import type * as fs from 'node:fs';
import { buildProject, removeProject } from '../../helpers/projectFixtures.ts';
import { waitFor } from '../../helpers/waitFor.js';
import { watchProject } from '#dist/electron/project/projectWatcher.js';

class FakeWatcher extends EventEmitter {
  closed = false;
  close(): void {
    this.closed = true;
  }
}

function watching(root: string, failures: Readonly<Record<string, string>> = {}) {
  const asked: string[] = [];
  const watchers: FakeWatcher[] = [];
  // eslint-disable-next-line no-restricted-syntax -- the fake watcher stands in for fs.watch's overloaded signature.
  const watch = ((directory: string) => {
    asked.push(path.relative(root, directory).split(path.sep).join('/'));
    const code = failures[path.relative(root, directory)];
    if (code !== undefined) {
      throw Object.assign(new Error(code), { code });
    }
    const watcher = new FakeWatcher();
    watchers.push(watcher);
    return watcher;
  }) as unknown as typeof fs.watch;
  const handle = watchProject({
    projectPath: root,
    send: () => undefined,
    isSelfWrite: () => false,
    noteExternalChange: () => undefined,
    notePageMayHaveChanged: () => undefined,
    scheduleThumb: () => undefined,
    mediaPattern: /\.png$/,
    watch,
  });
  return { handle, asked, watchers };
}

test('src, public and the folder settings are watched', (context) => {
  const built = buildProject({ 'package.json': '{}', 'src/pages/index.astro': '', 'public/a.png': '', '.stacki/folders.json': '{}' });
  context.after(() => removeProject(built.root));
  const { handle, asked } = watching(built.root);
  context.after(() => handle.close());
  assert.deepEqual(asked.filter((entry) => !entry.startsWith('.stacki/apps')).slice(0, 3), ['src', 'public', '.stacki']);
  assert.deepEqual(handle.degraded, []);
});

test('a folder that cannot be watched is reported and the others are still watched', (context) => {
  const built = buildProject({ 'package.json': '{}', 'src/pages/index.astro': '', 'public/a.png': '' });
  context.after(() => removeProject(built.root));
  const { handle, asked } = watching(built.root, { src: 'ENOSPC' });
  context.after(() => handle.close());
  assert.ok(asked.includes('public'), 'public is still watched');
  assert.deepEqual(
    handle.degraded.map((entry) => [path.relative(built.root, entry.directory), entry.code]),
    [['src', 'ENOSPC']],
  );
});

test('a watcher that errors while running is closed and the error is absorbed', (context) => {
  const built = buildProject({ 'package.json': '{}', 'src/pages/index.astro': '' });
  context.after(() => removeProject(built.root));
  const { handle, watchers } = watching(built.root);
  context.after(() => handle.close());
  const first = watchers[0];
  assert.ok(first !== undefined);
  assert.doesNotThrow(() => first.emit('error', Object.assign(new Error('gone'), { code: 'EPERM' })));
  assert.equal(first.closed, true);
  assert.deepEqual(
    handle.degraded.map((entry) => entry.code),
    ['EPERM'],
  );
});

test('a project with no src folder opens with nothing to watch there', (context) => {
  const built = buildProject({ 'package.json': '{}' });
  context.after(() => removeProject(built.root));
  const { handle } = watching(built.root, { src: 'ENOENT' });
  context.after(() => handle.close());
  assert.deepEqual(
    handle.degraded.map((entry) => entry.code),
    ['ENOENT'],
  );
});

test('a literal srcDir in astro.config is the folder that is watched', (context) => {
  const built = buildProject({ 'package.json': '{}', 'astro.config.mjs': "export default { srcDir: './website' };", 'website/pages/index.astro': '' });
  context.after(() => removeProject(built.root));
  const { handle, asked } = watching(built.root);
  context.after(() => handle.close());
  assert.equal(asked[0], 'website');
});

// Every listener the watcher armed, by folder relative to the root ('' is the root), and what it sent.
function listening(root: string, selfWrites: ReadonlySet<string> = new Set()) {
  // A folder can be watched twice (`.stacki` for its settings and for its apps): every listener hears the event.
  const listeners = new Map<string, ((event: string, filename: string) => void)[]>();
  const sent: { readonly channel: string; readonly payload: unknown }[] = [];
  // eslint-disable-next-line no-restricted-syntax -- the fake watcher stands in for fs.watch's overloaded signature.
  const watch = ((directory: string, _options: unknown, listener: (event: string, filename: string) => void) => {
    const folder = path.relative(root, directory).split(path.sep).join('/');
    listeners.set(folder, [...(listeners.get(folder) ?? []), listener]);
    return new FakeWatcher();
  }) as unknown as typeof fs.watch;
  const handle = watchProject({
    projectPath: root,
    send: (channel, payload) => sent.push({ channel, payload }),
    isSelfWrite: (absolute) => selfWrites.has(path.relative(root, absolute).split(path.sep).join('/')),
    noteExternalChange: () => undefined,
    notePageMayHaveChanged: () => undefined,
    scheduleThumb: () => undefined,
    mediaPattern: /\.png$/,
    watch,
  });
  const fire = (folder: string, filename: string): void => {
    const heard = listeners.get(folder) ?? [];
    assert.ok(heard.length > 0, `${folder || 'the root'} is watched`);
    for (const listener of heard) {
      listener('change', filename);
    }
  };
  const announced = async (): Promise<readonly string[]> => {
    const event = await waitFor({
      what: 'fs:changed',
      read: () => sent.find((entry) => entry.channel === 'fs:changed'),
      until: (entry) => entry !== undefined,
    });
    const files: unknown = event === undefined ? undefined : Reflect.get(Object(event.payload), 'files');
    assert.ok(Array.isArray(files));
    return files.map((file: unknown) => path.relative(root, String(file)).split(path.sep).join('/'));
  };
  return { handle, fire, sent, announced };
}

test('a lint config at the root edited outside Stacki is announced by name; other root files are not', async (context) => {
  const built = buildProject({ 'package.json': '{}', 'src/pages/index.astro': '', 'eslint.config.mjs': 'export default [];' });
  context.after(() => removeProject(built.root));
  const { handle, fire, sent, announced } = listening(built.root);
  context.after(() => handle.close());
  fire('', 'README.md');
  fire('', 'astro.config.mjs');
  fire('', 'eslint.config.mjs');
  fire('', 'lighthouserc.json');
  assert.deepEqual([...(await announced())].sort(), ['eslint.config.mjs', 'lighthouserc.json']);
  assert.equal(sent.filter((entry) => entry.channel === 'fs:changed').length, 1, 'one announcement for the burst');
});

test('the app\u2019s own write of a lint config is not announced again', async (context) => {
  const built = buildProject({ 'package.json': '{}', 'src/pages/index.astro': '' });
  context.after(() => removeProject(built.root));
  const { handle, fire, announced } = listening(built.root, new Set(['stylelint.stacki.json']));
  context.after(() => handle.close());
  fire('', 'stylelint.stacki.json');
  fire('', 'package.json');
  assert.deepEqual(await announced(), ['package.json']);
});

test('.stacki/audits.json edited outside Stacki is announced by name; the app\u2019s own save is not', async (context) => {
  const built = buildProject({ 'package.json': '{}', 'src/pages/index.astro': '', '.stacki/audits.json': '{}' });
  context.after(() => removeProject(built.root));
  const outside = listening(built.root);
  context.after(() => outside.handle.close());
  outside.fire('.stacki', 'audits.json');
  assert.deepEqual(await outside.announced(), ['.stacki/audits.json']);
  const own = listening(built.root, new Set(['.stacki/audits.json']));
  context.after(() => own.handle.close());
  own.fire('.stacki', 'audits.json');
  own.fire('', 'eslint.config.js');
  assert.deepEqual(await own.announced(), ['eslint.config.js'], 'only the outside edit is announced');
});

test('the content config and entries of any format, edited outside Stacki, tell the CMS; other modules do not', async (context) => {
  const built = buildProject({ 'package.json': '{}', 'src/pages/index.astro': '' });
  context.after(() => removeProject(built.root));
  const heardFor = async (file: string): Promise<readonly string[]> => {
    const { handle, fire, sent } = listening(built.root);
    fire('src', file);
    // A stylesheet changed after it is told after it, by the same delay: once that is in, whatever `file` had to say is too.
    fire('src', 'styles/last.css');
    await waitFor({ what: `the change after ${file}`, read: () => sent.some((entry) => entry.channel === 'css:changed'), until: (heard) => heard });
    handle.close();
    return sent.map((entry) => entry.channel).filter((channel) => channel !== 'css:changed');
  };
  for (const file of ['content.config.ts', 'content.config.mjs', 'content/config.ts', 'content\\config.js', 'content/team.yaml', 'data/list.json']) {
    assert.deepEqual(await heardFor(file), ['cms:changed'], file);
  }
  // A Markdown file is a page too, whose own notice waits a little less.
  assert.deepEqual([...(await heardFor('content/blog/first.md'))].sort(), ['cms:changed', 'fs:changed']);
  for (const file of ['lib/content.config.ts', 'content.config.test.ts', 'content/blog/config.ts', 'lib/date.ts']) {
    assert.deepEqual(await heardFor(file), [], file);
  }
});
