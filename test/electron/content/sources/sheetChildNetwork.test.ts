// Goal: the child-process plumbing the real-Astro sheet suite (sheetSourceBuild) depends on works with Windows paths,
// which the macOS and Linux runners never produce. The preload a child Node imports is named by a file URL, never a
// bare path: on Windows `--import=C:\...` failed with ERR_UNSUPPORTED_ESM_URL_SCHEME ("Received protocol 'c:'")
// before Astro ran. The scratch folders a real Astro builds in are named by their native real path, so an 8.3 short
// temporary path (`C:\Users\RUNNER~1\...`) never reaches Astro as its root.
// Method: preloadImportFlag is checked on Windows path forms (drive letters, a short name, spaces, a UNC share)
// through Node's own `windows` switch, and its refusals on relative paths; then the flag childNetwork writes is run
// for real in a child Node on this system, which must load the preload and resolve a stand-in name to 127.0.0.1.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { longTemporaryFolder } from '../../../helpers/longTemporaryFolder.ts';
import { childNetwork, preloadImportFlag, scratchFolder } from '../../../helpers/sheetServer.ts';

const WINDOWS = { windows: true } as const;
const POSIX = { windows: false } as const;

test('a Windows preload path becomes a file URL, never a path whose drive reads as a URL scheme', () => {
  const cases = [
    [
      'C:\\Users\\RUNNER~1\\AppData\\Local\\Temp\\stacki-sheet-net-ab12\\sheet-test-hosts.mjs',
      'file:///C:/Users/RUNNER%7E1/AppData/Local/Temp/stacki-sheet-net-ab12/sheet-test-hosts.mjs',
    ],
    ['D:\\a\\stacki\\stacki\\hosts.mjs', 'file:///D:/a/stacki/stacki/hosts.mjs'],
    ['C:\\Users\\Ann Lee\\Temp\\hosts.mjs', 'file:///C:/Users/Ann%20Lee/Temp/hosts.mjs'],
    ['\\\\server\\share\\hosts.mjs', 'file://server/share/hosts.mjs'],
  ] as const;
  for (const [file, href] of cases) {
    const flag = preloadImportFlag(file, WINDOWS);
    assert.equal(flag, `--import=${href}`);
    assert.equal(new URL(flag.slice('--import='.length)).protocol, 'file:', file);
    // The URL names the same file: Node turns it back into the path the preload was written to.
    assert.equal(fileURLToPath(href, WINDOWS), file);
    assert.doesNotMatch(flag, /\s/, 'NODE_OPTIONS needs no quoting');
  }
});

test('a POSIX preload path becomes a file URL too', () => {
  assert.equal(preloadImportFlag('/tmp/stacki sheet/hosts.mjs', POSIX), '--import=file:///tmp/stacki%20sheet/hosts.mjs');
});

test('a relative preload path is refused in either style', () => {
  assert.throws(() => preloadImportFlag('hosts.mjs', WINDOWS), /preloadImportFlag: expected an absolute path, got hosts\.mjs/);
  assert.throws(() => preloadImportFlag('C:hosts.mjs', WINDOWS), /expected an absolute path/);
  assert.throws(() => preloadImportFlag('hosts.mjs', POSIX), /expected an absolute path/);
  // A Windows drive path is not absolute as a POSIX path: the style is never guessed from the text.
  assert.throws(() => preloadImportFlag('C:\\hosts.mjs', POSIX), /expected an absolute path/);
});

test('a scratch folder is named by its native real path', (context) => {
  const folder = scratchFolder(context, 'stacki-sheet-long-');
  assert.equal(folder, fs.realpathSync.native(folder));
  const own = longTemporaryFolder('stacki-long-temporary-');
  context.after(() => fs.rmSync(own, { recursive: true, force: true }));
  assert.equal(own, fs.realpathSync.native(own));
  assert.throws(() => longTemporaryFolder(''), /expected a plain name prefix/);
  assert.throws(() => longTemporaryFolder('a/b-'), /expected a plain name prefix/);
  assert.throws(() => longTemporaryFolder('a\\b-'), /expected a plain name prefix/);
});

test('a child Node loads the preload childNetwork names and answers the stand-in names with 127.0.0.1', (context) => {
  const network = childNetwork(scratchFolder(context, 'stacki-sheet-child-'), 1);
  assert.match(network['NODE_OPTIONS'] ?? '', /^--import=file:\/\//);
  const probe = [
    "const dns = require('node:dns');",
    "dns.lookup('docs.google.com', (error, address) => {",
    "  dns.lookup('registry.npmjs.org', (refused) => {",
    '    console.log(JSON.stringify({ error: String(error?.message), address, refused: String(refused?.code) }));',
    '  });',
    '});',
  ].join('\n');
  const environment: NodeJS.ProcessEnv = { ...process.env, ...network };
  delete environment['ELECTRON_RUN_AS_NODE'];
  const run = spawnSync(process.execPath, ['-e', probe], { encoding: 'utf8', timeout: 30_000, env: environment });
  assert.equal(run.status, 0, run.stderr);
  const answer: unknown = JSON.parse(run.stdout.trim());
  assert.deepEqual(answer, { error: 'undefined', address: '127.0.0.1', refused: 'ENOTFOUND' });
});
