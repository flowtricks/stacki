// Goal: the restart watcher (electron/preview/restartWatcher.ts) reports a change a running preview never loads, once
// per burst, and nothing else: a config edit is one trigger; the same bytes written again are none; a local file the
// config imports (in any folder) is part of the config, and an import added later is followed; a folder appearing
// in node_modules is install activity; the marker an install writes last is a dependency trigger; Stacki's own cache
// folder (.avb, written on every start) and .env are silent. Closing stops every report.
// Method: the real watcher over a temporary project on disk and real fs.watch, with a recorder for what it sends. The
// test owns the two clocks a fixed pause would guess at. The operating system's events are observed as they reach
// the watcher (its `watch` is wrapped), so "the watcher has seen the write" is a fact, not a wait; and the coalescing
// timer is injected, so the test ends a burst itself. "Nothing more" is then exact: every event of the write has
// reached the watcher and the burst is over, and nothing was sent. Arming is shown the same way: probe files the
// watcher ignores are written until it is seen receiving them. Every wait is bounded (waitFor.js).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { watchFolder, watchRestartTriggers, RESTART_WATCH_LIMITS } from '#dist/electron/preview/restartWatcher.js';
import { detectPackageManager } from '#dist/electron/project/packageManager.js';
import { waitFor } from '../../helpers/waitFor.js';
import type { DevProjectChange } from '#dist/shared/ipc/devServerControl.js';

type Sent = DevProjectChange;

/** One event as the operating system delivered it to a watcher: the folder watched and the entry named. */
interface Delivered {
  readonly folder: string;
  readonly name: string | undefined;
}

function project(context: { after: (run: () => void) => void }, files: Readonly<Record<string, string>> = {}) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-restart-watch-')));
  fs.writeFileSync(path.join(root, 'astro.config.mjs'), 'export default {};\n');
  for (const [name, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, name)), { recursive: true });
    fs.writeFileSync(path.join(root, name), text);
  }
  fs.writeFileSync(path.join(root, 'package.json'), '{}');
  fs.mkdirSync(path.join(root, 'node_modules'));
  const sent: Sent[] = [];
  const delivered: Delivered[] = [];
  // The watcher's own events, recorded before it sees them.
  const watchRecorded = (folder: string, listener: (name: string | undefined) => void) =>
    watchFolder(folder, (name) => {
      delivered.push({ folder, name });
      listener(name);
    });
  // The coalescing timer, held for the test to run: at most one is pending at a time (restartWatcher.ts `schedule`).
  let pending: (() => void) | undefined;
  const timers = {
    arm: (delayMs: number, callback: () => void) => {
      assert.equal(delayMs, RESTART_WATCH_LIMITS.coalesceMs, 'the only timer is the coalescing window');
      assert.equal(pending, undefined, 'one burst at a time');
      pending = callback;
      return 1;
    },
    disarm: () => {
      pending = undefined;
    },
  };
  const watch = watchRestartTriggers({
    projectPath: root,
    manager: detectPackageManager(root),
    send: (_channel, payload) => sent.push(payload),
    watch: watchRecorded,
    now: () => 1_000,
    timers,
  });
  // An outside observer of the project folder, for what happens after the watcher itself is closed.
  const observed: (string | undefined)[] = [];
  const observer = watchFolder(root, (name) => observed.push(name));
  context.after(() => {
    watch.close();
    observer.close();
    fs.rmSync(root, { recursive: true, force: true });
  });
  // Ends the burst under way, as the coalescing window would.
  const endBurst = () => {
    const run = pending;
    pending = undefined;
    run?.();
  };
  const packages = path.join(root, 'node_modules');
  const seenSince = (mark: number, folder: string, name: string) => delivered.slice(mark).some((each) => each.folder === folder && each.name === name);
  // Waits until each named write has reached the watcher, then ends the burst.
  const settle = async (mark: number, writes: readonly (readonly [string, string])[]) => {
    await waitFor({
      what: `the watcher saw ${writes.map(([, name]) => name).join(', ')}`,
      read: () => writes.every(([folder, name]) => seenSince(mark, folder, name)),
      until: (seen: boolean) => seen,
    });
    endBurst();
  };
  // Writes probes both watchers ignore (a name no trigger has; a dot entry of node_modules) until both, and the
  // observer, are seen receiving them: the system's watchers are armed. `folders`: more folders the watcher should be
  // following (where imported files are), probed the same way. Then starts from a clean record.
  const armed = async (folders: readonly string[] = []) => {
    let probe = 0;
    const sentBefore = sent.length;
    await waitFor({
      what: 'the watchers armed',
      read: () => {
        probe += 1;
        fs.writeFileSync(path.join(root, `arm-${probe}.txt`), '');
        fs.writeFileSync(path.join(packages, `.arm-${probe}`), '');
        for (const folder of folders) {
          fs.writeFileSync(path.join(folder, `arm-${probe}.txt`), '');
        }
        const rootSeen = delivered.some((each) => each.folder === root && each.name?.startsWith('arm-') === true);
        const packagesSeen = delivered.some((each) => each.folder === packages && each.name?.startsWith('.arm-') === true);
        const foldersSeen = folders.every((folder) => delivered.some((each) => each.folder === folder && each.name?.startsWith('arm-') === true));
        return rootSeen && packagesSeen && foldersSeen && observed.length > 0;
      },
      until: (ready: boolean) => ready,
    });
    endBurst();
    assert.deepEqual(sent.slice(sentBefore), [], 'probes are not changes a restart is for');
  };
  return { root, packages, sent, watch, delivered, observed, armed, settle, endBurst };
}

const triggersOf = (sent: readonly Sent[]) => sent.filter((each) => each.kind === 'trigger');
const activityOf = (sent: readonly Sent[]) => sent.filter((each) => each.kind === 'activity');
const triggerNames = (sent: readonly Sent[]) => sent.flatMap((each) => (each.kind === 'trigger' ? [each.triggers] : []));

test('an Astro config edit is one trigger, and the same bytes again are none', async (context) => {
  const { root, sent, delivered, armed, settle } = project(context);
  await armed();
  let mark = delivered.length;
  fs.writeFileSync(path.join(root, 'astro.config.mjs'), "export default { site: 'https://a.example' };\n");
  fs.writeFileSync(path.join(root, 'astro.config.mjs'), "export default { site: 'https://b.example' };\n");
  await settle(mark, [[root, 'astro.config.mjs']]);
  assert.deepEqual(triggersOf(sent), [{ kind: 'trigger', triggers: ['astro-config'], atMs: 1_000 }], 'two writes in a burst are one report');
  mark = delivered.length;
  fs.writeFileSync(path.join(root, 'astro.config.mjs'), "export default { site: 'https://b.example' };\n");
  await settle(mark, [[root, 'astro.config.mjs']]);
  assert.equal(triggersOf(sent).length, 1, 'the same bytes again change nothing');
});

test('an install: packages are activity, its finishing marker is the trigger, caches are silent', async (context) => {
  const { root, packages, sent, delivered, armed, settle } = project(context);
  await armed();
  let mark = delivered.length;
  fs.mkdirSync(path.join(packages, '.avb'));
  fs.writeFileSync(path.join(packages, '.avb', 'astro.config.mjs'), '');
  fs.writeFileSync(path.join(root, '.env'), 'PUBLIC_A=1\n');
  await settle(mark, [
    [packages, '.avb'],
    [root, '.env'],
  ]);
  assert.deepEqual(sent, [], 'Stacki’s own cache and .env are not changes a restart is for');
  mark = delivered.length;
  fs.mkdirSync(path.join(packages, 'left-pad'));
  await settle(mark, [[packages, 'left-pad']]);
  assert.equal(activityOf(sent).length, 1, 'a package folder is install activity');
  assert.equal(triggersOf(sent).length, 0, 'a package folder alone restarts nothing');
  mark = delivered.length;
  fs.writeFileSync(path.join(packages, '.package-lock.json'), '{"lockfileVersion":3}');
  await settle(mark, [[packages, '.package-lock.json']]);
  assert.deepEqual(triggerNames(sent), [['dependencies']]);
});

test('a lockfile and a tsconfig in one burst are one report naming both', async (context) => {
  const { root, sent, delivered, armed, settle } = project(context);
  await armed();
  const mark = delivered.length;
  fs.writeFileSync(path.join(root, 'package-lock.json'), '{"lockfileVersion":3}');
  fs.writeFileSync(path.join(root, 'tsconfig.json'), '{"compilerOptions":{}}');
  await settle(mark, [
    [root, 'package-lock.json'],
    [root, 'tsconfig.json'],
  ]);
  assert.deepEqual(triggerNames(sent), [['dependencies', 'typescript-config']]);
});

test('closed, it reports nothing', async (context) => {
  const { root, sent, watch, observed, armed, endBurst } = project(context);
  await armed();
  watch.close();
  const mark = observed.length;
  fs.writeFileSync(path.join(root, 'astro.config.mjs'), 'export default { base: "/x" };\n');
  await waitFor({
    what: 'the write seen by the outside observer',
    read: () => observed.slice(mark).includes('astro.config.mjs'),
    until: (seen: boolean) => seen,
  });
  endBurst();
  assert.deepEqual(sent, []);
});

test('a file the config imports is part of the config: an edit is one trigger, the same bytes none', async (context) => {
  const { root, sent, delivered, armed, settle } = project(context, {
    'astro.config.mjs': "import fonts from './config/fonts.mjs';\nimport site from './site.mjs';\nexport default { fonts };\n",
    'config/fonts.mjs': 'export default [];\n',
    'site.mjs': "export default 'a';\n",
  });
  const config = path.join(root, 'config');
  await armed([config]);
  let mark = delivered.length;
  fs.writeFileSync(path.join(config, 'fonts.mjs'), "export default [{ name: 'Inter' }];\n");
  fs.writeFileSync(path.join(config, 'fonts.mjs'), "export default [{ name: 'Inter', weights: [400] }];\n");
  await settle(mark, [[config, 'fonts.mjs']]);
  assert.deepEqual(triggersOf(sent), [{ kind: 'trigger', triggers: ['astro-config'], atMs: 1_000 }], 'a burst of saves is one report');
  mark = delivered.length;
  fs.writeFileSync(path.join(config, 'fonts.mjs'), "export default [{ name: 'Inter', weights: [400] }];\n");
  await settle(mark, [[config, 'fonts.mjs']]);
  assert.equal(triggersOf(sent).length, 1, 'the same bytes again change nothing');
  mark = delivered.length;
  fs.writeFileSync(path.join(root, 'site.mjs'), "export default 'b';\n");
  await settle(mark, [[root, 'site.mjs']]);
  assert.equal(triggersOf(sent).length, 2, 'an imported file beside the config is one too');
  mark = delivered.length;
  fs.writeFileSync(path.join(config, 'unrelated.mjs'), 'export default 1;\n');
  await settle(mark, [[config, 'unrelated.mjs']]);
  assert.equal(triggersOf(sent).length, 2, 'a file the config does not import is nothing');
});

test('an import the config gains is followed from then on, and one it drops is let go', async (context) => {
  const { root, sent, delivered, armed, settle } = project(context, { 'helpers/later.mjs': 'export default 1;\n' });
  const helpers = path.join(root, 'helpers');
  await armed();
  let mark = delivered.length;
  fs.writeFileSync(path.join(helpers, 'later.mjs'), 'export default 2;\n');
  fs.writeFileSync(path.join(root, 'arm-before.txt'), '');
  await settle(mark, [[root, 'arm-before.txt']]);
  assert.equal(triggersOf(sent).length, 0, 'not imported yet: nothing');
  mark = delivered.length;
  fs.writeFileSync(path.join(root, 'astro.config.mjs'), "import later from './helpers/later.mjs';\nexport default {};\n");
  await settle(mark, [[root, 'astro.config.mjs']]);
  assert.equal(triggersOf(sent).length, 1, 'the config edit that adds the import');
  await armed([helpers]);
  mark = delivered.length;
  fs.writeFileSync(path.join(helpers, 'later.mjs'), 'export default 3;\n');
  await settle(mark, [[helpers, 'later.mjs']]);
  assert.equal(triggersOf(sent).length, 2, 'the newly imported file is part of the config now');
  mark = delivered.length;
  fs.writeFileSync(path.join(root, 'astro.config.mjs'), 'export default {};\n');
  await settle(mark, [[root, 'astro.config.mjs']]);
  assert.equal(triggersOf(sent).length, 3, 'the config edit that drops it');
  mark = delivered.length;
  fs.writeFileSync(path.join(helpers, 'later.mjs'), 'export default 4;\n');
  fs.writeFileSync(path.join(root, 'arm-after.txt'), '');
  await settle(mark, [[root, 'arm-after.txt']]);
  assert.equal(triggersOf(sent).length, 3, 'dropped: its edits are nothing again');
});
