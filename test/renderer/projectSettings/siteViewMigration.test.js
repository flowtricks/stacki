// Goal: Site settings folded into Config (docs/settings-duplicates.md), so every remembered or linked `site` view
// lands on Config without an error: a link or request naming `site` opens Config, and a rail order an older build
// stored (Site moved onto the rail, or kept in the Settings list) puts Config where Site was, once. Invalid input
// (another word, a number, an inherited key such as `__proto__`) migrates to nothing.
// Method: the real settingsSections.ts and railOrder.ts, bundled by the app's bundler (rendererModule.js), are run on
// stored values written the way an older build wrote them.
const test = require('node:test');
const assert = require('node:assert/strict');
const loadRenderer = require('../../helpers/rendererModule.js');

const { currentSettingsViewId, LEGACY_SETTINGS_VIEWS, SETTINGS_VIEW_IDS } = loadRenderer('src/lib/settingsSections.ts');
const { parseStoredRailOrder, resolveRailOrder } = loadRenderer('src/app/railOrder.ts');
const { DEFAULT_RAIL_ORDER } = loadRenderer('src/app/railDefaults.ts');

test('a remembered or linked Site view opens Config', () => {
  assert.ok(!SETTINGS_VIEW_IDS.includes('site'), 'the Site view is gone');
  assert.equal(currentSettingsViewId('site'), 'config');
  assert.equal(currentSettingsViewId('fonts'), 'fonts');
  assert.equal(currentSettingsViewId('nonsense'), undefined);
  assert.equal(currentSettingsViewId(7), undefined);
  assert.equal(currentSettingsViewId('__proto__'), undefined, 'only the table’s own entries migrate');
  for (const target of Object.values(LEGACY_SETTINGS_VIEWS)) {
    assert.ok(SETTINGS_VIEW_IDS.includes(target));
  }
});

test('a rail order an older build stored with Site lands on Config, wherever Site was', () => {
  const stored = JSON.stringify({
    version: 2,
    top: ['elements', 'site', 'pages'],
    bottom: ['selectors'],
    settings: ['secrets', 'config', 'fonts'],
  });
  const parsed = parseStoredRailOrder(stored);
  assert.ok(parsed !== undefined);
  assert.deepEqual(parsed.top, ['elements', 'config', 'pages'], 'Config takes Site’s place on the rail');
  assert.ok(!parsed.settings.includes('config'), 'the later Config is a repeat and is dropped');
  const resolved = resolveRailOrder(DEFAULT_RAIL_ORDER, parsed);
  const all = [...resolved.top, ...resolved.bottom, ...resolved.settings];
  assert.ok(!all.includes('site'));
  assert.equal(all.filter((id) => id === 'config').length, 1);
  const onlySettings = parseStoredRailOrder(JSON.stringify({ version: 2, top: [], bottom: [], settings: ['fonts', 'site', 'redirects'] }));
  assert.deepEqual(onlySettings?.settings, ['fonts', 'config', 'redirects']);
});
