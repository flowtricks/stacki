// Goal: shared/properties/variableGroups.ts sections custom property names the way the Variables
// panel does, because the panel and the variable picker call this one function.
// Methodology: names mirror the panel's screenshot (selection, button, button-2 and link
// sections, with plain `background` and `text` beside them), asserting the section titles, their
// rows in declaration order, the short labels, how a narrowing keeps the grouping, and that the
// electron module the panel imports re-exports the very same function.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { arrangeNames, prefixSections, shortLabel, substituteVariables } from '#dist/shared/properties/variableGroups.js';
import * as panelGroups from '#dist/electron/project/cssVarGroups.js';

const NAMES = [
  '--background',
  '--background-2',
  '--text',
  '--text-2',
  '--selection-background',
  '--selection-text',
  '--button-background',
  '--button-border',
  '--button-text',
  '--button-2-background',
  '--button-2-border',
  '--button-2-text',
  '--link-text',
  '--link-border',
];

test('the picker and the panel share the one sectioning function', () => {
  assert.equal(panelGroups.prefixSections, prefixSections);
});

test('sections follow the panel: shared leading parts that are not variables themselves', () => {
  const blocks = arrangeNames(NAMES, new Set(NAMES));
  assert.deepEqual(
    blocks.map((block) => block.title),
    [undefined, 'selection', 'button', 'button-2', 'link'],
  );
  assert.deepEqual(blocks[0]?.names, ['--background', '--background-2', '--text', '--text-2']);
  assert.deepEqual(blocks[2]?.names, ['--button-background', '--button-border', '--button-text']);
  assert.deepEqual(blocks[3]?.names, ['--button-2-background', '--button-2-border', '--button-2-text']);
});

test('short labels drop the section prefix, and only that', () => {
  assert.equal(shortLabel('--button-text', 'button'), 'text');
  assert.equal(shortLabel('--button-2-text', 'button-2'), 'text');
  assert.equal(shortLabel('--background', undefined), 'background');
  assert.equal(shortLabel('--text-2', 'button'), 'text-2');
});

test('narrowing hides rows and empty sections but never regroups', () => {
  const shown = new Set(['--button-text', '--link-text', '--text']);
  const blocks = arrangeNames(NAMES, shown);
  assert.deepEqual(
    blocks.map((block) => [block.title, block.names]),
    [
      [undefined, ['--text']],
      ['button', ['--button-text']],
      ['link', ['--link-text']],
    ],
  );
  assert.deepEqual(arrangeNames(NAMES, new Set()), []);
});

test('a scope with no sections is one untitled block in the order given', () => {
  const names = ['--space-1', '--radius', '--ink'];
  assert.deepEqual(arrangeNames(names, new Set(names)), [{ title: undefined, names }]);
});

test('var() is followed through a chain of any length, fallbacks included', () => {
  const values = new Map(Array.from({ length: 20_000 }, (_, index) => [`--v${index}`, `var(--v${index + 1})`]));
  values.set('--v20000', '4px');
  assert.equal(
    substituteVariables('var(--v0) var(--missing, var(--v19999))', (name) => values.get(name)),
    '4px 4px',
  );
});

test('a variable that reads itself ends, keeping the var() where the cycle closes', () => {
  const values = new Map([
    ['--a', 'var(--b)'],
    ['--b', 'var(--a)'],
    ['--grows', 'calc(var(--grows) + 1px)'],
  ]);
  assert.equal(
    substituteVariables('var(--a)', (name) => values.get(name)),
    'var(--a)',
  );
  assert.match(
    substituteVariables('var(--grows)', (name) => values.get(name)),
    /var\(--grows\)/,
  );
  const doubled = new Map(Array.from({ length: 40 }, (_, index) => [`--d${index}`, `var(--d${index + 1}) var(--d${index + 1})`]));
  doubled.set('--d40', 'x');
  assert.ok(substituteVariables('var(--d0)', (name) => doubled.get(name)).length <= 2 * 1024 * 1024, 'a doubling value stops at the browser limit');
});
