// Goal: the files whose change restarts the preview are exactly the ones a running Astro dev server never loads
// (docs/preview-restart.md, measured): the Astro config, tsconfig/jsconfig, the lockfiles, and the marker a package
// manager writes into node_modules when an install ends. Everything Astro or Vite already reloads (.env, the content
// config, package.json) is not one, and node_modules' caches (Stacki's own .avb, Vite's .vite) never are, or each
// restart would cause the next. An event that changed nothing (same bytes) is not a change.
// Method: the pure classifiers over tables, and the stamp comparison over each pair of stamp kinds.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { classifyPackagesEntry, classifyProjectEntry, sameStamp } from '#dist/electron/preview/restartTriggers.js';

test('the project folder: configs and lockfiles are triggers, files Astro reloads itself are not', () => {
  const expected: ReadonlyArray<readonly [string, string | undefined]> = [
    ['astro.config.mjs', 'astro-config'],
    ['astro.config.ts', 'astro-config'],
    ['astro.config.mts', 'astro-config'],
    ['astro.config.js', 'astro-config'],
    ['astro.config.cjs', 'astro-config'],
    ['tsconfig.json', 'typescript-config'],
    ['jsconfig.json', 'typescript-config'],
    ['package-lock.json', 'dependencies'],
    ['npm-shrinkwrap.json', 'dependencies'],
    ['pnpm-lock.yaml', 'dependencies'],
    ['yarn.lock', 'dependencies'],
    ['bun.lock', 'dependencies'],
    ['bun.lockb', 'dependencies'],
    ['.env', undefined],
    ['.env.production', undefined],
    ['package.json', undefined],
    ['README.md', undefined],
    ['astro.config.mjs.bak', undefined],
    ['.astro', undefined],
    ['node_modules', undefined],
    ['x'.repeat(300), undefined],
  ];
  for (const [name, trigger] of expected) {
    assert.equal(classifyProjectEntry(name), trigger, name);
  }
});

test('node_modules: install markers are triggers, packages are activity, caches are nothing', () => {
  const expected: ReadonlyArray<readonly [string, string]> = [
    ['.package-lock.json', 'dependencies'],
    ['.modules.yaml', 'dependencies'],
    ['.yarn-state.yml', 'dependencies'],
    ['.yarn-integrity', 'dependencies'],
    ['.bin', 'activity'],
    ['astro', 'activity'],
    ['@astrojs', 'activity'],
    ['.avb', 'ignored'],
    ['.vite', 'ignored'],
    ['.astro', 'ignored'],
    ['.cache', 'ignored'],
    ['', 'ignored'],
    ['p'.repeat(300), 'ignored'],
  ];
  for (const [name, change] of expected) {
    assert.equal(classifyPackagesEntry(name), change, name || '(empty)');
  }
});

test('a path is never classified as an entry', () => {
  assert.throws(() => classifyProjectEntry('src/astro.config.mjs'), /Assertion failed: classifyProjectEntry/);
  assert.throws(() => classifyPackagesEntry('astro/package.json'), /Assertion failed: classifyPackagesEntry/);
});

test('stamps: the same bytes, size and time, or absence are no change; anything else is', () => {
  const content = (digest: string) => ({ kind: 'content', digest }) as const;
  const large = (sizeBytes: number, modifiedMs: number) => ({ kind: 'large', sizeBytes, modifiedMs }) as const;
  const missing = { kind: 'missing' } as const;
  assert.equal(sameStamp(undefined, missing), false, 'a file never seen is a change');
  assert.equal(sameStamp(missing, missing), true);
  assert.equal(sameStamp(content('a'), content('a')), true);
  assert.equal(sameStamp(content('a'), content('b')), false);
  assert.equal(sameStamp(content('a'), missing), false, 'a removed config is a change');
  assert.equal(sameStamp(missing, content('a')), false, 'a new config is a change');
  assert.equal(sameStamp(large(10, 1), large(10, 1)), true);
  assert.equal(sameStamp(large(10, 1), large(11, 1)), false);
  assert.equal(sameStamp(large(10, 1), large(10, 2)), false);
  assert.equal(sameStamp(large(10, 1), content('a')), false);
});
