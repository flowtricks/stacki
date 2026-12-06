// Goal: two quick settings saves to `.stacki/audits.json` both land, and a change made elsewhere is still not overwritten.
// Method: the real settings bridge, bundled with esbuild; the bridge writes to an in-memory file that refuses a stale base,
// as the app's does. The negative space: a save over bytes someone else changed is refused.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const esbuild = require('esbuild');
const { repoPath, ROOT } = require('../../helpers/sources.js');

const output = repoPath('node_modules/.stacki-test/audit-settings-saves.cjs');
fs.mkdirSync(path.dirname(output), { recursive: true });
esbuild.buildSync({
  stdin: {
    contents: [
      "export { readAuditIgnores, changeAuditIgnores } from './src/features/audits/auditsBridge';",
      "export { parseAuditIgnoresSource, withCheckSetting } from './shared/properties/auditIgnores';",
    ].join('\n'),
    resolveDir: ROOT,
    loader: 'ts',
  },
  outfile: output,
  bundle: true,
  platform: 'node',
  format: 'cjs',
  logLevel: 'silent',
});
const app = require(output);

test('two settings saves made at once both land, and a change made elsewhere is still not overwritten', async () => {
  let source;
  globalThis.window = {
    avb: {
      projectMetadata: async () => ({ ok: true, value: source === undefined ? {} : { source } }),
      writeProjectMetadata: async ({ write }) => {
        if (write.base !== source) {
          return { ok: false, error: { code: 'conflict', message: 'Changed in another editor.' } };
        }
        source = write.source;
        return { ok: true, value: { source } };
      },
    },
  };
  const read = await app.readAuditIgnores('/project');
  const off = { enabled: false, priority: undefined };
  const saves = ['img-alt', 'html-lang'].map((check) => app.changeAuditIgnores('/project', read.value, (file) => app.withCheckSetting(file, check, off)));
  const [first, second] = await Promise.all(saves);
  assert.ok(first.ok, first.error);
  assert.ok(second.ok, second.error);
  assert.deepEqual(Object.keys(app.parseAuditIgnoresSource(source).checks).sort(), ['html-lang', 'img-alt']);
  // Someone else's write: a save over what was read before it is refused.
  const stale = second.value;
  source = source.replace('"version": 2', '"version":  2');
  const refused = await app.changeAuditIgnores('/project', stale, (file) => file);
  assert.equal(refused.ok, false);
  delete globalThis.window;
});
