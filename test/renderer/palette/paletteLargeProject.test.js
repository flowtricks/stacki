// Goal: the Components panel works on a project of any size (issue 152: a panel with more than about 220 components
// failed with "Role listeners are bounded"). Rows past the old caps must be listed, searchable and reachable.
// Method: build 6,000 components in 300 folders; rank them (the search runs over every component, not a drawn slice),
// group them, and cut the groups the way the list draws its first batch and each later one.
const test = require('node:test');
const assert = require('node:assert/strict');
const palette = require('../../helpers/rendererModule')('src/features/palette/PalettePanel.tsx');
const model = require('../../helpers/rendererModule')('src/features/palette/paletteModel.ts');
const rank = require('../../helpers/rendererModule')('src/lib/insertRank.ts');

const components = Array.from({ length: 6_000 }, (_, at) => ({
  name: `Section${at}`,
  folder: `folder${at % 300}`,
  path: `/project/src/components/folder${at % 300}/Section${at}.astro`,
}));

test('a component far past any old cap is found by search', () => {
  const found = rank.rankInsertItems(components, 'Section5999');
  assert.ok(
    found.some((item) => item.name === 'Section5999'),
    'the last of 6,000 components is ranked',
  );
});

test('the groups are cut by component count, whole groups first, and every component is reachable', () => {
  const groups = model.groupPaletteComponents(components);
  const total = groups.reduce((sum, [, items]) => sum + items.length, 0);
  assert.equal(total, 6_000, 'grouping drops nothing');
  const first = palette.groupsUpTo(groups, 200);
  assert.equal(
    first.reduce((sum, [, items]) => sum + items.length, 0),
    200,
  );
  assert.equal(palette.groupsUpTo(groups, 6_000).length, groups.length);
  assert.equal(
    palette.groupsUpTo(groups, 6_000).reduce((sum, [, items]) => sum + items.length, 0),
    6_000,
  );
  assert.deepEqual(palette.groupsUpTo(groups, 0), []);
});
