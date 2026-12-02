// Goal: the restart watcher (electron/preview/restartWatcher.ts) reports a change a running preview never loads, once
// per burst, and nothing else: a config edit is one trigger; the same bytes written again are none; a folder appearing
// in node_modules is install activity; the marker an install writes last is a dependency trigger; Stacki's own cache
// folder (.avb, written on every start) and .env are silent. Closing stops every report.
// Method: the real watcher over a temporary project on disk, real fs.watch, and a recorder for what it sends. Every wait
// is for a stated condition with a bound (waitFor.js), and a "nothing more" check waits past the coalescing window.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { watchRestartTriggers, RESTART_WATCH_LIMITS } from '#dist/electron/preview/restartWatcher.js';
import { waitFor } from '../../helpers/waitFor.js';
import type { DevProjectChange } from '#dist/shared/ipc/devServerControl.js';

const quietMs = RESTART_WATCH_LIMITS.coalesceMs * 4;
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function project(context: { after: (run: () => void) => void }) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-restart-watch-')));
  fs.writeFileSync(path.join(root, 'astro.config.mjs'), 'export default {};\n');
  fs.writeFileSync(path.join(root, 'package.json'), '{}');
  fs.mkdirSync(path.join(root, 'node_modules'));
  const sent: Sent[] = [];
  const watch = watchRestartTriggers({ projectPath: root, send: (_channel, payload) => sent.push(payload), now: () => 1_000 });
  context.after(() => {
    watch.close();
    fs.rmSync(root, { recursive: true, force: true });
  });
  return { root, sent, watch };
}

type Sent = DevProjectChange;
const triggersOf = (sent: readonly Sent[]) => sent.filter((each) => each.kind === 'trigger');
const activityOf = (sent: readonly Sent[]) => sent.filter((each) => each.kind === 'activity');
const triggerNames = (sent: readonly Sent[]) => sent.flatMap((each) => (each.kind === 'trigger' ? [each.triggers] : []));

test('an Astro config edit is one trigger, and the same bytes again are none', async (context) => {
  const { root, sent } = project(context);
  await sleep(quietMs); // The operating system's watcher is armed.
  fs.writeFileSync(path.join(root, 'astro.config.mjs'), "export default { site: 'https://a.example' };\n");
  fs.writeFileSync(path.join(root, 'astro.config.mjs'), "export default { site: 'https://b.example' };\n");
  await waitFor({ what: 'a trigger', read: () => triggersOf(sent), until: (found: readonly Sent[]) => found.length > 0 });
  await sleep(quietMs);
  assert.deepEqual(triggersOf(sent), [{ kind: 'trigger', triggers: ['astro-config'], atMs: 1_000 }], 'two writes in a burst are one report');
  fs.writeFileSync(path.join(root, 'astro.config.mjs'), "export default { site: 'https://b.example' };\n");
  await sleep(quietMs);
  assert.equal(triggersOf(sent).length, 1, 'the same bytes again change nothing');
});

test('an install: packages are activity, its finishing marker is the trigger, caches are silent', async (context) => {
  const { root, sent } = project(context);
  await sleep(quietMs);
  fs.mkdirSync(path.join(root, 'node_modules', '.avb'));
  fs.writeFileSync(path.join(root, 'node_modules', '.avb', 'astro.config.mjs'), '');
  fs.writeFileSync(path.join(root, '.env'), 'PUBLIC_A=1\n');
  await sleep(quietMs);
  assert.deepEqual(sent, [], 'Stacki’s own cache and .env are not changes a restart is for');
  fs.mkdirSync(path.join(root, 'node_modules', 'left-pad'));
  await waitFor({ what: 'install activity', read: () => activityOf(sent), until: (found: readonly Sent[]) => found.length > 0 });
  assert.equal(triggersOf(sent).length, 0, 'a package folder alone restarts nothing');
  fs.writeFileSync(path.join(root, 'node_modules', '.package-lock.json'), '{"lockfileVersion":3}');
  await waitFor({ what: 'a dependency trigger', read: () => triggersOf(sent), until: (found: readonly Sent[]) => found.length > 0 });
  assert.deepEqual(triggerNames(sent), [['dependencies']]);
});

test('a lockfile and a tsconfig in one burst are one report naming both', async (context) => {
  const { root, sent } = project(context);
  await sleep(quietMs);
  fs.writeFileSync(path.join(root, 'package-lock.json'), '{"lockfileVersion":3}');
  fs.writeFileSync(path.join(root, 'tsconfig.json'), '{"compilerOptions":{}}');
  await waitFor({ what: 'a trigger', read: () => triggersOf(sent), until: (found: readonly Sent[]) => found.length > 0 });
  await sleep(quietMs);
  assert.deepEqual(triggerNames(sent), [['dependencies', 'typescript-config']]);
});

test('closed, it reports nothing', async (context) => {
  const { root, sent, watch } = project(context);
  await sleep(quietMs);
  watch.close();
  fs.writeFileSync(path.join(root, 'astro.config.mjs'), 'export default { base: "/x" };\n');
  await sleep(quietMs);
  assert.deepEqual(sent, []);
});
