// Goal: an edit to the project's Astro config, or to a local file the config imports, reaches the page the preview
// serves without anyone restarting it (flowtricks/stacki-releases#5); a config that does not load keeps the running
// server and its page, says why, and the next good save recovers. This is the issue's own reproduction: a
// `vite.define` value shown on the page, which only a fresh process reads again.
// Method: a real Astro (Studio's installed copy, linked into a temporary project; skipped without it) started by the
// real DevServers with Stacki's generated config, and the real restart watcher over the project folder. The test plays
// the renderer's scheduler: each trigger the watcher reports is answered with the automatic restart request main
// receives (`restartOnRequest`). Every wait is on observed state, bounded (waitFor.js): the watcher's report, then
// the page's text. The config check (configCheck.ts) is exercised with real syntax and runtime errors.
const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { repoPath } = require('../../helpers/sources.js');
const { waitFor } = require('../../helpers/waitFor.js');
const { DevServers } = require('#dist/electron/handlers/devServers.js');
const { watchRestartTriggers } = require('#dist/electron/preview/restartWatcher.js');
const { checkAstroConfig } = require('#dist/electron/preview/configCheck.js');
const { setToolPathHome } = require('#dist/electron/lib/nodeTools.js');
const { removeFolder } = require('../../helpers/removeFolder.ts');
setToolPathHome(os.homedir());

const STUDIO_MODULES = repoPath('studio/node_modules');
const REAL = fs.existsSync(path.join(STUDIO_MODULES, 'astro', 'package.json'));
const realOnly = REAL ? {} : { skip: 'studio/node_modules has no astro (run npm --prefix studio ci)' };

const configWith = (suffix) =>
  [
    "import { value } from './config/value.mjs';",
    `export default { vite: { define: { 'import.meta.env.CONFIG_TEST': JSON.stringify(value + '-${suffix}') } } };`,
    '',
  ].join('\n');

// A project whose page prints the define the config sets, from a value a helper file holds. node_modules is a real
// folder of links to Studio's packages, so what Stacki and Vite write there (.avb, .vite) stays in the fixture.
function fixture(context) {
  const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-config-restart-')));
  fs.mkdirSync(path.join(root, 'node_modules'));
  for (const entry of fs.readdirSync(STUDIO_MODULES)) {
    if (entry.startsWith('.') && entry !== '.bin') {
      continue;
    }
    fs.symlinkSync(path.join(STUDIO_MODULES, entry), path.join(root, 'node_modules', entry));
  }
  fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ name: 'config-restart', private: true, type: 'module' }));
  fs.mkdirSync(path.join(root, 'src', 'pages'), { recursive: true });
  fs.writeFileSync(path.join(root, 'src', 'pages', 'index.astro'), '<html><body><p id="value">{import.meta.env.CONFIG_TEST}</p></body></html>\n');
  fs.mkdirSync(path.join(root, 'config'));
  fs.writeFileSync(path.join(root, 'config', 'value.mjs'), "export const value = 'helper1';\n");
  fs.writeFileSync(path.join(root, 'astro.config.mjs'), configWith('one'));
  const events = [];
  const servers = new DevServers({ send: (channel, payload) => events.push({ channel, payload }) });
  servers.installedBin = async () => path.join(root, 'node_modules', '.bin', 'astro');
  const triggers = [];
  const watcher = watchRestartTriggers({
    projectPath: root,
    manager: 'npm',
    send: (_channel, change) => {
      if (change.kind === 'trigger') {
        triggers.push(change);
      }
    },
  });
  context.after(async () => {
    watcher.close();
    const child = servers.current()?.proc;
    try {
      await servers.pause();
    } catch (error) {
      child?.kill('SIGKILL');
      throw error;
    }
    removeFolder(root);
  });
  // Writes `file`, waits for the watcher to report it, and answers the report as the scheduler would.
  const changeAndRestart = async (file, text) => {
    const before = triggers.length;
    fs.writeFileSync(path.join(root, file), text);
    const reported = await waitFor({ what: `the watcher reported ${file}`, read: () => triggers.slice(before), until: (seen) => seen.length > 0 });
    assert.deepEqual(reported.at(-1).triggers, ['astro-config']);
    return servers.restartOnRequest({ projectPath: root, reason: 'auto', changedAtMs: reported.at(-1).atMs });
  };
  return { root, servers, events, changeAndRestart };
}

async function shownValue(url) {
  const html = await (await fetch(`${url}/`)).text();
  return /id="value"[^>]*>([^<]*)</.exec(html)?.[1];
}

test('a config edit, then a helper edit, reach the page; a broken config keeps the page and recovers', { ...realOnly, timeout: 240_000 }, async (context) => {
  const { root, servers, changeAndRestart } = fixture(context);
  const { url } = await servers.start(root, () => {});
  assert.equal(await shownValue(url), 'helper1-one', 'the first start shows the config as it was');

  const edited = await changeAndRestart('astro.config.mjs', configWith('two'));
  assert.deepEqual(edited, { ok: true, value: { kind: 'restarted', url } });
  assert.equal(await shownValue(url), 'helper1-two', 'the config edit is on the page, no manual restart');

  const helper = await changeAndRestart(path.join('config', 'value.mjs'), "export const value = 'helper2';\n");
  assert.deepEqual(helper, { ok: true, value: { kind: 'restarted', url } });
  assert.equal(await shownValue(url), 'helper2-two', 'the imported file is read afresh too');

  const running = servers.current();
  const broken = await changeAndRestart('astro.config.mjs', "import { value } from './config/value.mjs';\nexport default { vite: { define: {\n");
  assert.equal(broken.ok, false);
  assert.equal(broken.ok === false && broken.error.kind, 'config-invalid', 'a config that does not load is said so');
  assert.match(broken.ok === false && broken.error.kind === 'config-invalid' ? broken.error.message : '', /astro\.config\.mjs/, 'the message names the file');
  assert.equal(servers.current(), running, 'the running server is kept');
  assert.equal(await shownValue(url), 'helper2-two', 'and so is its page');

  const fixed = await changeAndRestart('astro.config.mjs', configWith('three'));
  assert.deepEqual(fixed, { ok: true, value: { kind: 'restarted', url } });
  assert.equal(await shownValue(url), 'helper2-three', 'the next good save recovers');
});

test('the config check: a config that loads, one with a syntax error, one that throws, one Astro rejects', realOnly, async (context) => {
  const { root } = fixture(context);
  assert.deepEqual(await checkAstroConfig(root, {}), { kind: 'loads' });
  fs.writeFileSync(path.join(root, 'astro.config.mjs'), "export default { site: 'https://a.example'\n");
  const syntax = await checkAstroConfig(root, {});
  assert.equal(syntax.kind, 'fails');
  fs.writeFileSync(path.join(root, 'astro.config.mjs'), "throw new Error('the config threw');\n");
  assert.deepEqual(await checkAstroConfig(root, {}), { kind: 'fails', message: 'the config threw' });
  fs.writeFileSync(path.join(root, 'astro.config.mjs'), "export default { trailingSlash: 'sometimes' };\n");
  const schema = await checkAstroConfig(root, {});
  assert.equal(schema.kind, 'fails');
  assert.match(schema.kind === 'fails' ? schema.message : '', /trailingSlash/, "Astro's own wording names the setting");
  fs.writeFileSync(path.join(root, 'astro.config.mjs'), 'process.exit(3);\n');
  assert.equal((await checkAstroConfig(root, {})).kind, 'fails', 'a config that ends the process does not load');
});

test('the config check without Node or without Astro: unchecked, so the restart goes ahead as before', async (context) => {
  const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-config-unchecked-')));
  context.after(() => removeFolder(root));
  fs.writeFileSync(path.join(root, 'astro.config.mjs'), 'export default {};\n');
  assert.equal((await checkAstroConfig(root, {}, { nodeBin: () => undefined })).kind, 'unchecked');
  const withoutAstro = await checkAstroConfig(root, {});
  assert.equal(withoutAstro.kind, 'unchecked');
});
