// Exercise the desktop defaults canvas boundary through its registered IPC handlers.
// Real temporary files verify creation, retiring on close (an empty page, deleted when a later canvas opens), path
// restrictions, and symlink rejection.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {
  RETIRED_CANVAS_KEEP_MS,
  RETIRED_CANVAS_SOURCE,
  RETIRED_CANVASES_KEPT_MAX,
  registerProjectMetadataHandlers,
} = require('#dist/electron/handlers/projectMetadataHandlers.js');
const { parseIpcPayload } = require('#dist/shared/ipc/ipcPayloads.js');
test('desktop creates and removes only bounded temporary defaults canvases', (context) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-defaults-canvas-'));
  context.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const handlers = new Map();
  registerProjectMetadataHandlers({
    ipcMain: { handle: (name, handler) => handlers.set(name, handler) },
    assertInProject: (file) => assert.ok(file.startsWith(fs.realpathSync(root) + path.sep)),
  });
  const invoke = (channel, input) => handlers.get(channel)(undefined, parseIpcPayload(channel, input));
  const file = '.stacki/canvas/12345678-1234-1234-1234-123456789012.astro';
  const canvas = { file, source: '<main>Starting content</main>' };
  assert.deepEqual(invoke('project:createDefaultsCanvas', { projectPath: root, canvas }), { file });
  assert.equal(fs.readFileSync(path.join(root, file), 'utf8'), canvas.source);
  assert.throws(() => invoke('project:createDefaultsCanvas', { projectPath: root, canvas }));
  invoke('project:removeDefaultsCanvas', { projectPath: root, file });
  // Closing empties the page rather than deleting it: the dev server may still be asked for it (projectMetadataHandlers.ts).
  assert.equal(fs.readFileSync(path.join(root, file), 'utf8'), RETIRED_CANVAS_SOURCE);
  invoke('project:removeDefaultsCanvas', { projectPath: root, file });
  assert.equal(fs.readFileSync(path.join(root, file), 'utf8'), RETIRED_CANVAS_SOURCE, 'closing twice changes nothing');
  // The next canvas keeps the page retired a moment ago: its frame stays on show until the new page is ready.
  const open = '.stacki/canvas/22345678-1234-1234-1234-123456789012.astro';
  invoke('project:createDefaultsCanvas', { projectPath: root, canvas: { file: open, source: canvas.source } });
  assert.equal(fs.readFileSync(path.join(root, file), 'utf8'), RETIRED_CANVAS_SOURCE, 'a page just retired is kept');
  // A later one deletes it, and keeps any page still open, however old.
  const settled = new Date(Date.now() - RETIRED_CANVAS_KEEP_MS - 1_000);
  fs.utimesSync(path.join(root, file), settled, settled);
  fs.utimesSync(path.join(root, open), settled, settled);
  const next = '.stacki/canvas/32345678-1234-1234-1234-123456789012.astro';
  invoke('project:createDefaultsCanvas', { projectPath: root, canvas: { file: next, source: canvas.source } });
  assert.equal(fs.existsSync(path.join(root, file)), false);
  assert.equal(fs.readFileSync(path.join(root, open), 'utf8'), canvas.source);
  invoke('project:removeDefaultsCanvas', { projectPath: root, file: open });
  invoke('project:removeDefaultsCanvas', { projectPath: root, file: next });
  // Removing a page that is already gone is not an error.
  fs.rmSync(path.join(root, next));
  invoke('project:removeDefaultsCanvas', { projectPath: root, file: next });
  assert.equal(fs.existsSync(path.join(root, next)), false);
  assert.throws(
    () =>
      invoke('project:removeDefaultsCanvas', {
        projectPath: root,
        file: 'src/components/Button.astro',
      }),
    /Invalid/,
  );
  fs.rmSync(path.join(root, '.stacki/canvas'), { recursive: true });
  fs.mkdirSync(path.join(root, 'outside'));
  fs.symlinkSync(path.join(root, 'outside'), path.join(root, '.stacki/canvas'));
  assert.throws(() => invoke('project:createDefaultsCanvas', { projectPath: root, canvas }), /symbolic/);
});

test('looking through more components than may be open at once, in a moment, is never refused', (context) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-defaults-canvas-'));
  context.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const handlers = new Map();
  registerProjectMetadataHandlers({
    ipcMain: { handle: (name, handler) => handlers.set(name, handler) },
    assertInProject: (file) => assert.ok(file.startsWith(fs.realpathSync(root) + path.sep)),
  });
  const invoke = (channel, input) => handlers.get(channel)(undefined, parseIpcPayload(channel, input));
  const fileAt = (index) => `.stacki/canvas/${String(index).padStart(8, '0')}-1234-1234-1234-123456789012.astro`;
  const open = (index) => invoke('project:createDefaultsCanvas', { projectPath: root, canvas: { file: fileAt(index), source: '<main></main>' } });
  open(0);
  // The next canvas opens before the last one closes, as the editor switches between two components.
  for (let index = 1; index <= 200; index++) {
    open(index);
    invoke('project:removeDefaultsCanvas', { projectPath: root, file: fileAt(index - 1) });
  }
  open(201);
  const pages = fs.readdirSync(path.join(root, '.stacki/canvas'));
  assert.equal(pages.length, RETIRED_CANVASES_KEPT_MAX + 2, 'the two open pages, and the last ones closed');
  assert.ok(pages.includes(path.basename(fileAt(199))), 'the page closed a moment ago is one of them');
  // Pages really open are still bounded.
  assert.throws(() => {
    for (let index = 300; index < 400; index++) {
      open(index);
    }
  }, /Too many/);
});
