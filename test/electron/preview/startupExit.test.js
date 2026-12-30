// Goal: intermediate startup exits never announce an offline preview during automatic retries.
// Method: run a temporary CLI that fails before serving HTTP, then verify fallback readiness,
// genuine exits after readiness, and the final rejection when every attempt fails. A failure Stacki knows the cause of
// (a Cloudflare adapter that no longer reads the site's Wrangler file) is said in plain words, never as the raw log.
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { once } = require('node:events');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { DevServers } = require('#dist/electron/handlers/devServers.js');
const { setToolPathHome } = require('#dist/electron/lib/nodeTools.js');
const { jsLiteral } = require('../../helpers/codeLiteral.js');
const { waitFor } = require('../../helpers/waitFor.js');
const { removeFolder } = require('../../helpers/removeFolder.ts');
setToolPathHome(os.homedir());

async function fixture(context, failures, said = 'Temporary startup failure') {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'stacki-startup-exit-'));
  const bin = path.join(directory, 'astro.mjs');
  await fs.writeFile(
    bin,
    [
      'import {existsSync, readFileSync, writeFileSync} from "node:fs";',
      'import {createServer} from "node:http";',
      'if (process.argv.includes("logs")) process.exit(0);',
      'const count = existsSync("attempts") ? Number(readFileSync("attempts", "utf8")) : 0;',
      'writeFileSync("attempts", String(count + 1));',
      `if (count < ${failures}) { console.error(${jsLiteral(said)}); process.exit(1); }`,
      'const port = Number(process.argv[process.argv.indexOf("--port") + 1]);',
      'createServer((request, response) => response.end("ready")).listen(port, "127.0.0.1");',
    ].join('\n'),
  );
  const events = [];
  const servers = new DevServers({ send: (channel, payload) => events.push({ channel, payload }) });
  // Keep the real process/retry logic; this CLI fixture needs no dependency installation.
  servers.installedBin = async () => bin;
  // One hook, the server first: Node skips the hooks after one that throws, and Windows refuses to remove the folder a
  // live process works in, so a separate removal that failed would leave the server running and the suite waiting.
  context.after(async () => {
    const child = servers.current()?.proc;
    try {
      await servers.pause();
    } catch (error) {
      child?.kill('SIGKILL');
      throw error;
    }
    removeFolder(directory);
  });
  return { directory, events, servers };
}

test('startup retries stay loading, while an exit after readiness is reported', async (context) => {
  const { directory, events, servers } = await fixture(context, 2);
  const result = await servers.start(directory, () => {});
  assert.equal(result.bare, true, 'The third attempt uses the fallback configuration');
  assert.equal(await fs.readFile(path.join(directory, 'attempts'), 'utf8'), '3');
  assert.ok(
    events.some((event) => event.channel === 'dev:log'),
    'Diagnostics remain available',
  );
  assert.equal(events.filter((event) => event.channel === 'dev:exit').length, 0);
  const child = servers.current().proc;
  const exited = once(child, 'exit');
  child.kill();
  await exited;
  // The verdict follows the process's output being read (devServerExit.ts), so it is waited for, not assumed at `exit`.
  const exits = await waitFor({
    what: 'the exit after readiness to be reported',
    read: () => events.filter((event) => event.channel === 'dev:exit'),
    until: (found) => found.length > 0,
  });
  assert.equal(exits.length, 1);
  assert.match(exits[0].payload.log, /ended by SIGTERM/, 'the log the stopped screen shows says how the server ended');
  assert.equal(servers.current(), undefined);
});

test('exhausted startup attempts fail through the start reply', async (context) => {
  const { directory, events, servers } = await fixture(context, 3);
  await assert.rejects(
    servers.start(directory, () => {}),
    /Temporary startup failure/,
  );
  assert.equal(await fs.readFile(path.join(directory, 'attempts'), 'utf8'), '3');
  assert.equal(events.filter((event) => event.channel === 'dev:exit').length, 0);
  assert.equal(servers.current(), undefined);
});

// As the adapter prints it: the reason first, then a stack trace longer than the end of the log a message keeps.
const ADAPTER_SAYS = `Found \`wrangler.jsonc\` but no \`cloudflare.config.ts\`.\n${'    at hookFn (astro/dist/integrations/hooks.js:39:18)\n'.repeat(60)}`;

/** Installs an adapter in the site by its package.json alone, beside a Wrangler file. */
async function adapterSite(directory, version) {
  const folder = path.join(directory, 'node_modules', '@astrojs', 'cloudflare');
  await fs.mkdir(folder, { recursive: true });
  await fs.writeFile(path.join(folder, 'package.json'), JSON.stringify({ name: '@astrojs/cloudflare', version }));
  await fs.writeFile(path.join(directory, 'wrangler.jsonc'), '{"name":"site"}');
}

test('an adapter that no longer reads the Wrangler file is said plainly, until a start that is not about it', async (context) => {
  const { directory, servers } = await fixture(context, 3, ADAPTER_SAYS);
  await adapterSite(directory, '15.0.1');
  await assert.rejects(
    servers.start(directory, () => {}),
    (error) => {
      assert.match(error.message, /^This site needs a cloudflare\.config\.ts file\. .*not wrangler\.jsonc\. Stacki can create it in Packages\.$/);
      return true;
    },
  );
  assert.equal(servers.unmovedCloudflare(directory), 'wrangler.jsonc', 'The offline pane offers the way to Packages');
  assert.equal(servers.unmovedCloudflare(path.join(directory, 'node_modules')), undefined);
  await fs.writeFile(path.join(directory, 'cloudflare.config.ts'), 'export default {};');
  await servers.start(directory, () => {});
  assert.equal(servers.unmovedCloudflare(directory), undefined);
});

test('a failure that is not about the Wrangler file is not blamed on it, and an untested version is named as a maybe', async (context) => {
  const other = await fixture(context, 3);
  await adapterSite(other.directory, '15.0.1');
  await assert.rejects(
    other.servers.start(other.directory, () => {}),
    /Temporary startup failure/,
  );
  assert.equal(other.servers.unmovedCloudflare(other.directory), undefined);
  const newer = await fixture(context, 3);
  await adapterSite(newer.directory, '99.1.0');
  await assert.rejects(
    newer.servers.start(newer.directory, () => {}),
    /Temporary startup failure[\s\S]*tested with @astrojs\/cloudflare 99\.1\.0 yet, which may be the cause\.$/,
  );
});
