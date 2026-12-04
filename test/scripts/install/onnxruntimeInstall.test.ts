// Goal: no install in CI reaches outside the npm registry for onnxruntime-node's optional CUDA providers. Linux CI's
// `npm ci` failed when that NuGet download timed out (Check run 47051254279); Stacki runs its speech model on
// onnxruntime-web and loads none of them.
// Method: parse every workflow that installs packages and require the skip in its workflow-wide environment, so a new
// job or a new workflow inherits it; then run onnxruntime-node's own flag parser with that setting and without it,
// so a renamed setting in a later onnxruntime-node fails here, not in CI.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { parse } from 'yaml';

const require = createRequire(import.meta.url);
const SETTING = 'ONNXRUNTIME_NODE_INSTALL';
const INSTALLS = /\bnpm (?:ci|install)\b|\bnpm --prefix \S+ (?:ci|install)\b/;
const WORKFLOWS_MAX = 100;

/** onnxruntime-node's parseInstallFlag, run in a child process so this process's environment is untouched. */
function installFlag(environment: Readonly<Record<string, string | undefined>>): string {
  const utilities = require.resolve('onnxruntime-node/script/install-utils.js');
  const run = spawnSync(process.execPath, ['-e', `process.stdout.write(JSON.stringify(require(${JSON.stringify(utilities)}).parseInstallFlag() ?? null))`], {
    encoding: 'utf8',
    env: { PATH: process.env['PATH'], ...environment },
    timeout: 30_000,
  });
  assert.equal(run.status, 0, run.stderr);
  return run.stdout;
}

test('every workflow that installs packages skips the onnxruntime-node download for all its jobs', () => {
  const names = readdirSync('.github/workflows').filter((name) => name.endsWith('.yml'));
  assert.ok(names.length <= WORKFLOWS_MAX, 'the workflows are bounded');
  const installing = names.filter((name) => INSTALLS.test(readFileSync(`.github/workflows/${name}`, 'utf8')));
  assert.ok(installing.includes('check.yml'), 'the Check workflow installs, so this test sees it');
  assert.ok(installing.includes('suite.yml'), 'the full-suite workflow installs, so this test sees it');
  for (const name of installing) {
    const parsed: unknown = parse(readFileSync(`.github/workflows/${name}`, 'utf8'), { maxAliasCount: 0, uniqueKeys: true });
    assert.ok(typeof parsed === 'object' && parsed !== null, `${name} is a mapping`);
    const environment: unknown = Reflect.get(parsed, 'env');
    assert.ok(typeof environment === 'object' && environment !== null, `${name} has a workflow-wide env`);
    assert.equal(Reflect.get(environment, SETTING), 'skip', `${name} skips onnxruntime-node's download`);
  }
});

test('onnxruntime-node reads that setting as "install nothing", and without it would install', () => {
  assert.equal(installFlag({ [SETTING]: 'skip' }), 'false', 'skip: no download');
  assert.equal(installFlag({}), 'null', 'unset: the platform default, which downloads CUDA on Linux x64');
});
