// Goal: Start from GitHub's Package manager and Formatter default to what the chosen repository already uses
// (owner's addition): each formatter Stacki sets up, a tool it does not (dprint, deno), and none, which falls back to
// Prettier; the repository's manager, else npm. A field the person changed keeps their choice when the repository's
// defaults arrive, and the repository's own formatter, chosen as it is, is kept untouched rather than set up again.
// Method: the pure helpers in src/features/welcome/githubStartDefaults.ts over every detected kind.
const test = require('node:test');
const assert = require('node:assert/strict');
const defaults = require('../../helpers/rendererModule')('src/features/welcome/githubStartDefaults.ts');

const inspected = (formatter, manager) => ({ defaultBranch: 'main', manager, formatter, isPrivate: false });

test('the formatter defaults to the repository’s own, for each one Stacki sets up', () => {
  for (const id of ['prettier', 'biome', 'vite-plus']) {
    assert.equal(defaults.formatterDefault(inspected({ kind: 'formatter', id }, 'npm')), id);
  }
});

test('a formatter Stacki does not set up is kept as it is', () => {
  assert.equal(defaults.formatterDefault(inspected({ kind: 'other', name: 'dprint' }, 'npm')), 'keep');
  assert.equal(defaults.formatterDefault(inspected({ kind: 'other', name: 'deno' }, 'npm')), 'keep');
});

test('a repository with no formatter, or none read yet, falls back to Prettier', () => {
  assert.equal(defaults.formatterDefault(inspected({ kind: 'none' }, 'npm')), 'prettier');
  assert.equal(defaults.formatterDefault(undefined), 'prettier');
});

test('the package manager defaults to the repository’s, else npm; Yarn is offered when the repository uses it', () => {
  assert.equal(defaults.managerDefault(inspected({ kind: 'none' }, 'pnpm')), 'pnpm');
  assert.equal(defaults.managerDefault(inspected({ kind: 'none' }, undefined)), 'npm');
  assert.equal(defaults.managerDefault(undefined), 'npm');
  assert.deepEqual(defaults.managerChoices(undefined), ['npm', 'pnpm', 'bun']);
  assert.deepEqual(defaults.managerChoices('yarn'), ['npm', 'pnpm', 'bun', 'yarn']);
  assert.deepEqual(defaults.managerChoices('bun'), ['npm', 'pnpm', 'bun']);
});

test('a field the person changed keeps their choice when the repository’s defaults arrive', () => {
  assert.deepEqual(defaults.withDefault({ value: 'prettier', touched: false }, 'biome'), { value: 'biome', touched: false });
  assert.deepEqual(defaults.withDefault({ value: 'none', touched: true }, 'biome'), { value: 'none', touched: true });
  assert.deepEqual(defaults.withDefault({ value: 'bun', touched: true }, 'pnpm'), { value: 'bun', touched: true });
});

test('the repository’s own formatter is kept untouched; another choice is swapped in', () => {
  const biome = { kind: 'formatter', id: 'biome' };
  assert.equal(defaults.formatterForRequest('biome', biome), 'keep');
  assert.equal(defaults.formatterForRequest('prettier', biome), 'prettier');
  assert.equal(defaults.formatterForRequest('none', biome), 'none');
  assert.equal(defaults.formatterForRequest('keep', { kind: 'other', name: 'dprint' }), 'keep');
  assert.equal(defaults.formatterForRequest('prettier', { kind: 'none' }), 'prettier');
  assert.equal(defaults.formatterForRequest('prettier', undefined), 'prettier');
});
