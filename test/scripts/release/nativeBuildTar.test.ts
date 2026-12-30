// Goal: keep `npm ci` working on Linux, where node-pty has no prebuilt binding and node-gyp builds it,
// while every copy of tar stays on the patched 8.x (7.x is open to GHSA-5qxq-cgm8-6j7r and
// GHSA-343g-5v7x-x325). The 1.4.25 rehearsal (Check run 47370249586) failed `npm ci` with code 7:
// node-gyp 12 piped the Node headers into `tar.extract({ cwd, strip })`, which tar 8 refuses ("extract
// needs input or file"). node-gyp 13.2 passes the download as `input`, so the override moves node-gyp
// there instead of holding it on tar 7.
// Methodology: resolve tar exactly as each consumer does (a require from the consumer's own module), then
// run the call that consumer makes in a child Node process: node-gyp's header extract from a download
// stream, and app-builder-lib's file extract and create. A macOS install never runs node-gyp for
// node-pty (it ships darwin prebuilds), so only this test catches the Linux break before CI does.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import { longTemporaryFolder } from '../../helpers/longTemporaryFolder.ts';
import { removeFolder } from '../../helpers/removeFolder.ts';

const CHILD_TIMEOUT_MS = 30_000;

// The child script: resolves tar from the consumer's module path (argv[1]) and runs one consumer's call.
const CHILD_SCRIPT = `
const { createRequire } = require('node:module');
const fs = require('node:fs');
const path = require('node:path');
const { finished, pipeline } = require('node:stream/promises');
const [consumer, mode, workFolder] = process.argv.slice(1);
const tar = createRequire(consumer)('tar');
const source = path.join(workFolder, 'source');
const archive = path.join(workFolder, 'headers.tar.gz');
const target = path.join(workFolder, 'target');
fs.mkdirSync(target);
(async () => {
  await tar.create({ gzip: true, file: archive, cwd: source }, ['node-v0']);
  if (mode === 'stream') {
    await pipeline(fs.createReadStream(archive), async (download) => {
      await tar.extract({ input: download.iterator({ destroyOnReturn: false }), strip: 1, cwd: target });
      await finished(download.resume());
    });
  } else {
    await tar.extract({ file: archive, strip: 1, cwd: target });
  }
  process.stdout.write(require(createRequire(consumer).resolve('tar/package.json')).version);
})().catch((error) => { process.stderr.write(String(error)); process.exit(1); });
`;

function runConsumer(consumer: string, mode: 'file' | 'stream'): { readonly version: string; readonly header: string } {
  const workFolder = longTemporaryFolder('stacki-native-tar-');
  try {
    mkdirSync(join(workFolder, 'source', 'node-v0', 'include'), { recursive: true });
    writeFileSync(join(workFolder, 'source', 'node-v0', 'include', 'node.h'), '// header\n');
    const child = spawnSync(process.execPath, ['--eval', CHILD_SCRIPT, consumer, mode, workFolder], {
      encoding: 'utf8',
      timeout: CHILD_TIMEOUT_MS,
    });
    assert.equal(child.status, 0, `${consumer} ${mode} extract failed: ${child.stderr}`);
    const header = readFileSync(join(workFolder, 'target', 'include', 'node.h'), 'utf8');
    return { version: child.stdout, header };
  } finally {
    removeFolder(workFolder);
  }
}

function majorOf(version: string): number {
  const major = Number(version.split('.')[0]);
  assert.ok(Number.isSafeInteger(major), `tar version ${JSON.stringify(version)} has no major`);
  return major;
}

test('node-gyp extracts the Node headers it streams, as it does when node-pty builds on Linux', () => {
  const consumer = resolve('node_modules/node-gyp/lib/install.js');
  assert.ok(existsSync(consumer), 'node-gyp is installed for @electron/rebuild and node-pty');
  const result = runConsumer(consumer, 'stream');
  assert.equal(result.header, '// header\n');
  assert.ok(majorOf(result.version) >= 8, `node-gyp resolved tar ${result.version}; the advisories are fixed only in 8`);
});

test('app-builder-lib keeps the patched tar 8 for its file extract and archive create', () => {
  const consumer = resolve('node_modules/app-builder-lib/out/targets/archive.js');
  assert.ok(existsSync(consumer), 'app-builder-lib is installed with electron-builder');
  const result = runConsumer(consumer, 'file');
  assert.equal(result.header, '// header\n');
  assert.ok(majorOf(result.version) >= 8, `app-builder-lib resolved tar ${result.version}; the advisories are fixed only in 8`);
});
