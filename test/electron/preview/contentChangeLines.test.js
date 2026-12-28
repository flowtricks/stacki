// Goal: main hears from the dev server when new content is in place, and only then: the generated preview config prints
// a line when Astro asks every page to reload (its sign that the content store changed), and the reader finds that line
// in output cut anywhere. Another reload, and output that only resembles the line, say nothing. The notice itself is
// parsed at the renderer's boundary.
// Method: the real generated config is written and imported as Astro would (test/helpers/mainHarness.ts), its plugin is
// given a stand-in Vite server, and what it prints is fed to the real reader in chunks of every size.
const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { createContentChangeReader } = require('#dist/electron/preview/contentChangeLines.js');
const { CONTENT_CHANGE_LINE, parseDevContentChange } = require('#dist/shared/ipc/devContentChange.js');

function read(chunks) {
  const heard = [];
  const reader = createContentChangeReader((change) => heard.push(change));
  for (const chunk of chunks) {
    reader(chunk);
  }
  return heard;
}

test('the preview config says new content is in place, once, and not for any other reload', async (context) => {
  const { mainHarness } = await import('../../helpers/mainHarness.ts');
  const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-content-line-')));
  fs.mkdirSync(path.join(root, 'src/pages'), { recursive: true });
  fs.writeFileSync(path.join(root, 'package.json'), '{"dependencies":{"astro":"*"}}');
  const harness = mainHarness(path.join(root, 'user'));
  context.after(() => {
    harness.dispose();
    fs.rmSync(root, { recursive: true, force: true });
  });
  const config = (await import(pathToFileURL(harness.call('writeMarkerConfig', root)).href)).default;
  const plugin = config.vite.plugins.find((candidate) => candidate.name === 'avb-morph');
  const sent = [];
  const hot = { send: (payload) => sent.push(payload) };
  plugin.configureServer({
    watcher: new EventEmitter(),
    middlewares: { use: () => undefined },
    hot,
    ws: hot,
    environments: { client: { hot } },
    config: { root },
  });
  let output = '';
  context.mock.method(console, 'log', (line) => {
    output += `${line}\n`;
  });
  const before = Date.now();
  hot.send({ type: 'full-reload', path: '/src/pages/index.astro' });
  hot.send({ type: 'full-reload' });
  hot.send({ type: 'custom', event: 'other' });
  assert.deepEqual(read([output]), []);
  hot.send({ type: 'full-reload', path: '*' });
  const heard = read([output]);
  assert.equal(heard.length, 1);
  assert.ok(heard[0].atMs >= before);
  assert.equal(sent.at(-1).event, 'avb:page-changed', 'the canvas still patches its page');
});

test('the line is found however the output is cut, among lines of any length', () => {
  const output = `one\n${'x'.repeat(5_000)}\n${CONTENT_CHANGE_LINE} 1700000000001\r\ntwo ${CONTENT_CHANGE_LINE} 5\n${CONTENT_CHANGE_LINE} 1700000000002\n`;
  for (const size of [1, 2, 7, 40, 300, output.length]) {
    const chunks = Array.from({ length: Math.ceil(output.length / size) }, (_, index) => output.slice(index * size, (index + 1) * size));
    assert.deepEqual(read(chunks), [{ atMs: 1_700_000_000_001 }, { atMs: 1_700_000_000_002 }], `chunks of ${size}`);
  }
});

test('a line without a time, and one not finished, say nothing', () => {
  assert.deepEqual(
    read([`${CONTENT_CHANGE_LINE}\n`, `${CONTENT_CHANGE_LINE} soon\n`, `${CONTENT_CHANGE_LINE} 0\n`, `${CONTENT_CHANGE_LINE} 99999999999999999999\n`]),
    [],
  );
  assert.deepEqual(read([`${CONTENT_CHANGE_LINE} 17`]), []);
});

test('the notice is refused without a real time', () => {
  assert.deepEqual(parseDevContentChange({ atMs: 5 }), { atMs: 5 });
  for (const bad of [undefined, {}, { atMs: 0 }, { atMs: -1 }, { atMs: 1.5 }, { atMs: '5' }]) {
    assert.throws(() => parseDevContentChange(bad), `${JSON.stringify(bad)} is refused`);
  }
});
