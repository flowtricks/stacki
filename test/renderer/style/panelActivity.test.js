// Goal: a hidden Style panel is not woken (src/features/style/model/panelActivity.ts): host changes and other
// wake-ups are noted while it sleeps and delivered once, each, when it is shown; an ended subscription is owed
// nothing; a host that never hides the panel (Studio) gets every wake-up at once.
// Method: the host and the gate built into one bundle (so they share the gate's state), host changes made with
// setHost, listeners counted.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { buildSync } = require('esbuild');
const { repoPath } = require('../../helpers/sources.js');

function load() {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-panel-activity-'));
  const output = path.join(directory, 'module.cjs');
  try {
    buildSync({
      stdin: { contents: "export * from './host';\nexport * from './panelActivity';\n", resolveDir: repoPath('src/features/style/model'), loader: 'ts' },
      outfile: output,
      bundle: true,
      platform: 'node',
      format: 'cjs',
      logLevel: 'silent',
    });
    return require(output);
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
}

const { getHost, onHostChange, setHost, sleepStylePanel, wakeStylePanel, stylePanelAwake, whileAwake } = load();

const flush = () => new Promise((resolve) => setImmediate(resolve));
const bumpHost = () => setHost({ ...getHost(), historyTick: getHost().historyTick + 1 });

test('wake-ups wait while the panel sleeps, and arrive once when it is shown', () => {
  let calls = 0;
  const wake = whileAwake(() => {
    calls += 1;
  });
  wake();
  assert.equal(calls, 1, 'awake: delivered at once');
  sleepStylePanel();
  assert.equal(stylePanelAwake(), false);
  wake();
  wake();
  assert.equal(calls, 1, 'asleep: noted, not delivered');
  wakeStylePanel();
  assert.equal(stylePanelAwake(), true);
  assert.equal(calls, 2, 'shown: delivered once however many were noted');
  wakeStylePanel();
  assert.equal(calls, 2, 'nothing is owed twice');
});

test('host changes reach a subscriber only while the panel is shown, and an ended one is owed nothing', async () => {
  let heard = 0;
  const stop = onHostChange(() => {
    heard += 1;
  });
  bumpHost();
  await flush();
  assert.equal(heard, 1, 'a change is heard while shown');
  sleepStylePanel();
  bumpHost();
  await flush();
  bumpHost();
  await flush();
  assert.equal(heard, 1, 'changes made while hidden are not heard');
  assert.equal(getHost().historyTick, 3, 'the host itself is current while hidden');
  wakeStylePanel();
  assert.equal(heard, 2, 'showing the panel delivers one notice for them');
  sleepStylePanel();
  bumpHost();
  await flush();
  stop();
  wakeStylePanel();
  assert.equal(heard, 2, 'a subscription that ended while hidden is owed nothing');
});
