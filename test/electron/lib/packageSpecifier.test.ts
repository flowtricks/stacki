// Goal: a file exported through a subpath pattern is named with the matched part written as it is. Code scanning
// flagged `replace('*', match)`, which reads `$&` and `$'` in the matched path as replacement patterns.
// Method: a package exports `./*` from `./dist/*.js`; plain, hostile (`$&`, `$'`, `$$`) and nested file names come
// back as written, and a file outside the pattern has no specifier. Paths are spelled as code intelligence spells them
// on every system (codeIntel/paths.ts: absolute, forward slashes), so the folders are joined with `path.posix`; the
// platform's own `path.join` would write backslashes on Windows, which no caller ever hands this function.
import assert from 'node:assert/strict';
import test from 'node:test';
import path from 'node:path';
import { exportedSpecifier } from '#dist/electron/lib/codeIntel/packageSpecifier.js';

const OWNER = { name: '@acme/ui', exports: { '.': './dist/index.js', './*': './dist/*.js' }, dependencies: [] };
const FOLDER = path.posix.join('/', 'workspace', 'ui');

test('the matched part of a pattern export is written as it is', () => {
  assert.equal(exportedSpecifier(OWNER, FOLDER, path.posix.join(FOLDER, 'dist', 'index.js')), '@acme/ui');
  assert.equal(exportedSpecifier(OWNER, FOLDER, path.posix.join(FOLDER, 'dist', 'button.js')), '@acme/ui/button');
  assert.equal(exportedSpecifier(OWNER, FOLDER, path.posix.join(FOLDER, 'dist', 'forms', 'field.js')), '@acme/ui/forms/field');
  for (const name of ['a$&b', "a$'b", 'a$$b', '$`']) {
    assert.equal(exportedSpecifier(OWNER, FOLDER, path.posix.join(FOLDER, 'dist', `${name}.js`)), `@acme/ui/${name}`, name);
  }
});

test('a file outside every export has no specifier', () => {
  assert.equal(exportedSpecifier(OWNER, FOLDER, path.posix.join(FOLDER, 'src', 'button.ts')), undefined);
});
