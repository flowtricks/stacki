// Goal: pin the clean-checkout preflight (ledger C-02). A fresh clone has no
// dist/, and the root type program includes test/**/*, so 710 test files import
// generated output that is not there; without the preflight the check prints
// 1,468 TS2307 lines that describe the checkout rather than the change.
// Method: the preflight is fed each failure shape in a throwaway directory (no
// dist, one missing root, a file where a root belongs, a partial build), and the
// roots it checks are pinned to the `#dist` specifiers the test tree imports, so
// a new generated root cannot be forgotten.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { DIST_ROOTS, distAdvice, missingDistRoots, unbuiltDistAdvice } from '../../../scripts/policy/checks.mts';

const ROOT = process.cwd();

function withTemporaryDirectory(run: (root: string) => void): void {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-dist-'));
  try {
    run(root);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}

test('missing dist roots are named in build order, and only directories count', () => {
  withTemporaryDirectory((root) => {
    assert.deepEqual(missingDistRoots(root), ['electron', 'scripts', 'shared']);
    for (const name of DIST_ROOTS) {
      fs.mkdirSync(path.join(root, 'dist', name), { recursive: true });
    }
    assert.deepEqual(missingDistRoots(root), []);
    // A file where a directory belongs is not a built root.
    fs.rmSync(path.join(root, 'dist', 'shared'), { recursive: true });
    fs.writeFileSync(path.join(root, 'dist', 'shared'), 'not a directory');
    assert.deepEqual(missingDistRoots(root), ['shared']);
  });
});

test('the advice is one line, names every missing root, and gives the one command', () => {
  const one = distAdvice(['shared']);
  assert.equal(one.split('\n').length, 1);
  assert.match(one, /dist\/shared/);
  assert.match(one, /which is missing/);
  assert.match(one, /`npm run build:runtime`/);
  const many = distAdvice(['electron', 'scripts']);
  assert.equal(many.split('\n').length, 1);
  assert.match(many, /dist\/electron, dist\/scripts/);
  assert.match(many, /which are missing/);
  assert.throws(() => distAdvice([]), /Assertion failed: distAdvice: something is missing/);
});

test('a partial build is named from the compiler output when its source exists', () => {
  withTemporaryDirectory((root) => {
    fs.mkdirSync(path.join(root, 'electron', 'app'), { recursive: true });
    fs.writeFileSync(path.join(root, 'electron', 'app', 'first.ts'), 'export const first = 1;\n');
    fs.writeFileSync(path.join(root, 'electron', 'app', 'second.tsx'), 'export const second = 2;\n');
    const output = (name: string): string =>
      `test/electron/app/partial.test.ts(1,1): error TS2307: Cannot find module '#dist/electron/app/${name}.js' or its corresponding type declarations.`;
    // The source exists, so rebuilding dist is the fix.
    const single = unbuiltDistAdvice(root, output('first'));
    assert.equal(single?.split('\n').length, 1);
    assert.ok((single ?? '').includes('#dist/electron/app/first.js'));
    assert.match(single ?? '', /`npm run build:runtime`/);
    // Two unbuilt modules: one is shown, the count of the rest is named.
    const pair = unbuiltDistAdvice(root, `${output('first')}\n${output('second')}`);
    assert.ok((pair ?? '').includes('#dist/electron/app/first.js and 1 more'));
    // No source means a stale import in the test, which a rebuild cannot fix;
    // the compiler's own message is the right one to keep.
    assert.equal(unbuiltDistAdvice(root, output('deleted')), undefined);
    assert.equal(unbuiltDistAdvice(root, 'error TS2322: Type string is not assignable to type number.'), undefined);
  });
});

test('the checked roots cover every generated import the test tree writes', () => {
  const listed = spawnSync('git', ['ls-files', '-z', '--', 'test'], { cwd: ROOT, encoding: 'utf8' });
  assert.equal(listed.status, 0, listed.stderr);
  const files = listed.stdout
    .split('\0')
    .filter((file) => /\.(?:cjs|js|mjs|mts|ts|tsx)$/.test(file))
    .filter((file) => !file.startsWith('test/fixtures/') && !file.startsWith('test/corpus/'));
  assert.ok(files.length > 0, 'the test tree has source files');
  const roots = new Set<string>();
  for (const file of files) {
    const text = fs.readFileSync(path.join(ROOT, file), 'utf8');
    for (const match of text.matchAll(/(?:from\s+|import\(|require\()['"]#dist\/([^/'"]+)\//g)) {
      const root = match[1];
      if (root !== undefined) {
        roots.add(root);
      }
    }
  }
  assert.deepEqual([...roots].sort(), [...DIST_ROOTS].sort());
});
