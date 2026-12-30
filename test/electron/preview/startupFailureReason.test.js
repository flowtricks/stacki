// Goal: a dev server that ends before it serves a page says why, and a server that is up is never taken for one that
// ended. A Linux report had only "Dev server exited before it was ready." in Diagnostics: a process ended by a signal
// (the out-of-memory killer's SIGKILL) prints nothing, and Node can emit `exit` before the last of a child's output has
// been read, so the verdict was made on a log that did not yet hold the daemon's "running at" line or the crash's error.
//
// Method: the real DevServers over a temporary CLI (as in startupExit.test.js) whose behaviour a `mode` file in the
// project picks. Two modes make the output arrive after `exit` for certain: the CLI starts a helper process that
// inherits its stdout and stderr and exits at once, and the helper writes only once the CLI is gone (and, for the crash,
// only once the test has seen that CLI gone and released it). The helper is detached, as a real daemon is: on Windows
// Node puts every child it starts in a job that ends the child when its parent exits, so an attached helper died with
// the CLI, wrote nothing, and both late-output cases failed on the Windows runner every night (runs 47834293320 and
// 48083910039: "It printed nothing before it ended"). The daemon case fails without the wait for the output: the
// verdict at `exit` found no "running at" line and every attempt was called a failure. The others end by SIGKILL with no
// output and exit with a code after printing. The install on open is the real DependencyInstalls with a package
// manager run that fails.
//
// Cleanup is one hook, the processes first: Windows refuses to remove the folder a live process works in.
const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { DevServers } = require('#dist/electron/handlers/devServers.js');
const { setToolPathHome } = require('#dist/electron/lib/nodeTools.js');
const { setDependencyInstallHost } = require('#dist/electron/project/dependencies/dependencyInstalls.js');
const { waitFor } = require('../../helpers/waitFor.js');
const { removeFolder } = require('../../helpers/removeFolder.ts');
setToolPathHome(os.homedir());

const CLI = [
  'import {appendFileSync, closeSync, existsSync, readFileSync} from "node:fs";',
  'import {spawn} from "node:child_process";',
  'import {createServer} from "node:http";',
  'const args = process.argv.slice(2);',
  'const lines = (file) => (existsSync(file) ? readFileSync(file, "utf8").split("\\n").filter(Boolean) : []);',
  'const gone = (pid) => { try { process.kill(pid, 0); return false; } catch { return true; } };',
  'if (args.includes("logs")) process.exit(0);',
  'if (args.includes("stop")) {',
  '  for (const pid of lines("helpers")) { try { process.kill(Number(pid), "SIGTERM"); } catch {} }',
  '  process.exit(0);',
  '}',
  'const port = Number(args[args.indexOf("--port") + 1]);',
  'if (args[0] === "helper") {',
  // The helper: holds the CLI's stdout and stderr, and writes once the CLI has exited (and been reaped).
  '  appendFileSync("helpers", `${process.pid}\\n`);',
  '  const [, what, parentText] = args;',
  '  const parent = Number(parentText);',
  '  if (what === "running") createServer((request, response) => response.end("ready")).listen(port, "127.0.0.1");',
  '  const timer = setInterval(() => {',
  '    if (!gone(parent)) return;',
  '    if (what === "crash" && !existsSync(`release-${parent}`)) return;',
  '    clearInterval(timer);',
  '    if (what === "running") process.stdout.write(`Dev server running at http://127.0.0.1:${port}/\\n`);',
  '    else process.stderr.write("[ERROR] Cannot find module \'late-crash-cause\'\\n");',
  '    closeSync(1);',
  '    closeSync(2);',
  '    if (what !== "running") process.exit(0);',
  '  }, 20);',
  '} else {',
  '  appendFileSync("clis", `${process.pid}\\n`);',
  '  const mode = readFileSync("mode", "utf8").trim();',
  '  if (mode === "sigkill") process.kill(process.pid, "SIGKILL");',
  '  if (mode === "exit-code") { process.stderr.write("Temporary startup failure\\n", () => process.exit(3)); }',
  '  if (mode === "late-running" || mode === "late-crash") {',
  '    const helper = spawn(process.execPath, [process.argv[1], "helper", mode.slice(5), String(process.pid), "--port", String(port)], { stdio: ["ignore", "inherit", "inherit"], detached: true, windowsHide: true });',
  '    helper.on("spawn", () => process.exit(mode === "late-running" ? 0 : 1));',
  '  }',
  '}',
].join('\n');

const alive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

const pidsIn = (file) => (fs.existsSync(file) ? fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map(Number) : []);

function fixture(context, mode) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-start-reason-'));
  const bin = path.join(directory, 'astro.mjs');
  fs.writeFileSync(bin, CLI);
  fs.writeFileSync(path.join(directory, 'mode'), mode);
  const events = [];
  const servers = new DevServers({ send: (channel, payload) => events.push({ channel, payload }) });
  servers.installedBin = async () => bin;
  context.after(async () => {
    const child = servers.current()?.proc;
    try {
      await servers.pause();
    } catch (error) {
      child?.kill('SIGKILL');
      throw error;
    }
    for (const pid of pidsIn(path.join(directory, 'helpers'))) {
      if (alive(pid)) {
        process.kill(pid, 'SIGKILL');
      }
    }
    await waitFor({
      what: 'every helper process to end',
      read: () => pidsIn(path.join(directory, 'helpers')).filter(alive),
      until: (left) => left.length === 0,
    });
    removeFolder(directory);
  });
  return { directory, events, servers };
}

// The failure message of a start that is expected to fail.
async function failureOf(started) {
  return started.then(
    () => assert.fail('the start was expected to fail'),
    (error) => String(error?.message ?? error),
  );
}

test('a daemon whose "running at" line is read after its CLI exited is held as running, not as ended', async (context) => {
  const { directory, servers } = fixture(context, 'late-running');
  const result = await servers.start(directory, () => {});
  assert.equal(result.bare, undefined, 'the first start, with the app’s config, is the one that served');
  const held = await waitFor({
    what: 'the server to be held as a daemon once its output has been read',
    read: () => servers.current(),
    until: (server) => server?.daemon === true,
  });
  assert.equal(held.url, result.url);
  assert.equal(pidsIn(path.join(directory, 'clis')).length, 1, 'no retry was made');
  assert.ok(await fetch(result.url).then((response) => response.ok));
});

test('a crash whose error comes after the CLI exited names the error and the exit code', async (context) => {
  const { directory, servers } = fixture(context, 'late-crash');
  const outcome = failureOf(servers.start(directory, () => {}));
  // Each attempt's helper writes only after its CLI has gone and the test has let it: three attempts, three releases,
  // and one more round to see the start settle.
  const released = new Set();
  let settled = 'running';
  outcome.then(() => {
    settled = 'settled';
  });
  for (let round = 0; round < 4 && settled === 'running'; round++) {
    const exited = await waitFor({
      what: 'an exited CLI not yet released, or the start to settle',
      read: () => pidsIn(path.join(directory, 'clis')).filter((pid) => !released.has(pid) && !alive(pid)),
      until: (found) => found.length > 0 || settled === 'settled',
    });
    for (const pid of exited) {
      released.add(pid);
      fs.writeFileSync(path.join(directory, `release-${pid}`), '');
    }
  }
  const message = await outcome;
  assert.match(message, /^Dev server exited before it was ready\./);
  assert.match(message, /late-crash-cause/, 'the error the CLI printed last is in the message');
  assert.match(message, /ended with exit code 1\./);
});

test('a server ended by SIGKILL, printing nothing, says so and names its command', async (context) => {
  if (process.platform === 'win32') {
    context.skip('Windows has no signals');
    return;
  }
  const { directory, servers } = fixture(context, 'sigkill');
  const message = await failureOf(servers.start(directory, () => {}));
  assert.match(message, /^Dev server exited before it was ready\./);
  assert.match(message, /ended by SIGKILL, from outside it/);
  assert.match(message, /most often the system running out of memory/);
  assert.match(message, /It printed nothing before it ended\./);
  const command = message.split('\n').find((line) => line.startsWith('Command: '));
  assert.ok(command !== undefined, 'the command is named');
  // The message is the --force retry's (start() reports the last attempt with the app's config).
  assert.match(
    command,
    / astro\.mjs dev --port \d+ --host 127\.0\.0\.1 --config node_modules\/\.avb\/astro\.config\.mjs --force$/,
    'paths are relative to the project',
  );
  assert.ok(!command.includes(path.basename(directory)), 'no path inside the project is spelled out whole');
});

test('a server that exits with a code says the code after what it printed', async (context) => {
  const { directory, servers } = fixture(context, 'exit-code');
  const message = await failureOf(servers.start(directory, () => {}));
  assert.match(message, /Temporary startup failure/);
  assert.match(message, /ended with exit code 3\./);
  assert.doesNotMatch(message, /printed nothing/, 'a server that printed is not said to have printed nothing');
});

test('a start after the install on open failed names that install', async (context) => {
  const installs = setDependencyInstallHost({
    notify: () => undefined,
    run: () => Promise.reject(new Error('npm ERR! code ENOSPC: no space left on device')),
    changed: () => undefined,
    detect: () => 'npm',
    check: () => ({ kind: 'needs-install', need: 'outdated', first: 'astro' }),
  });
  const { directory, servers } = fixture(context, 'exit-code');
  installs.ensure(directory);
  await installs.settled(directory);
  assert.equal(installs.state(directory)?.kind, 'failed');
  const message = await failureOf(servers.start(directory, () => {}));
  assert.match(message, /The dependency install that ran when the project opened failed \(npm\): npm ERR! code ENOSPC/);
  assert.match(message, /The preview started with the packages as they are\./);
});
