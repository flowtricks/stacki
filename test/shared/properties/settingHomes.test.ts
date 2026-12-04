// Goal: every setting has exactly one home across the settings-type panels (owner decision, 2026-12-03;
// docs/settings-duplicates.md). The registry (shared/properties/settingHomes.ts) must report a setting two panels
// expose, a setting a panel exposes away from its home, and a setting with no home; Config must draw no option
// another panel owns (fonts, redirects) and every option it is home to exactly once; prerequisite writes (the
// sitemap's web address, Page settings' adapter) must stay with a panel that is not the setting's home; Config's
// "More options" folds must hide at least four settings unless a reason is written down; every setting Config draws
// must have a tip (curated words in English) or be marked as deliberately raw with a reason. The migration of the old
// `site` view is test/renderer/projectSettings/siteViewMigration.test.js.
// Method: the registry's pure checks are run on the real exposures (Config's computed from its sections) and on
// hand-made invalid ones (a duplicate, a missing home, a setting away from its home), so each failure is proven to be
// caught.
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  homeOf,
  homeOfAstroOption,
  PANEL_EXPOSURES,
  prerequisiteProblems,
  SETTING_PANELS,
  SETTING_PREREQUISITES,
  settingHomeProblems,
  type PanelExposure,
  type SettingId,
} from '#dist/shared/properties/settingHomes.js';
import { CONFIG_OPTIONS, configOption, helpSourceOf, UNCURATED_HELP_REASON } from '#dist/shared/properties/configOptions/configCatalog.js';
import {
  CONFIG_SCREEN_OPTIONS,
  CONFIG_SECTIONS,
  foldProblem,
  MORE_OPTIONS_FIELDS_MIN,
  SMALL_FOLD_REASONS,
} from '#dist/shared/properties/configOptions/configSections.js';
import { messages as english } from '#dist/shared/properties/i18n/messages/en/index.js';

const configExposure = (): PanelExposure => ({ panel: 'config', settings: CONFIG_SCREEN_OPTIONS.map((id): SettingId => `astro:${id}`) });

const allExposures = (): readonly PanelExposure[] => [
  configExposure(),
  ...Object.entries(PANEL_EXPOSURES).map(([panel, settings]) => {
    const known = SETTING_PANELS.find((each) => each === panel);
    assert.ok(known !== undefined, `${panel} is a settings panel`);
    return { panel: known, settings };
  }),
];

test('the real panels expose every setting from its one home', () => {
  assert.deepEqual(settingHomeProblems(allExposures()), []);
});

test('a setting two panels expose is reported as a duplicate', () => {
  const problems = settingHomeProblems([configExposure(), { panel: 'fonts', settings: ['astro:fonts', 'astro:site'] }]);
  assert.ok(problems.some((problem) => problem.kind === 'duplicate' && problem.setting === 'astro:site'));
  assert.ok(problems.some((problem) => problem.kind === 'awayFromHome' && problem.setting === 'astro:site' && problem.panel === 'fonts'));
});

test('Config drawing an option another panel owns is reported', () => {
  const problems = settingHomeProblems([{ panel: 'config', settings: ['astro:site', 'astro:fonts', 'astro:redirects'] }]);
  assert.deepEqual(
    problems.map((problem) => (problem.kind === 'awayFromHome' ? `${problem.setting}>${problem.home}` : problem.kind)),
    ['astro:fonts>fonts', 'astro:redirects>redirects'],
  );
});

test('a setting with no home is reported', () => {
  const problems = settingHomeProblems([{ panel: 'secrets', settings: ['file:.env', 'file:.env.secret-copy'] }]);
  assert.deepEqual(problems, [{ kind: 'missingHome', setting: 'file:.env.secret-copy', panel: 'secrets' }]);
  assert.equal(homeOf('file:.env.secret-copy'), undefined);
  assert.equal(homeOf('astro:vite.build.cssTarget'), 'config', 'an astro.config option nobody names is Config’s');
});

test('Config draws every option it is home to exactly once, and none another panel owns', () => {
  assert.equal(new Set(CONFIG_SCREEN_OPTIONS).size, CONFIG_SCREEN_OPTIONS.length, 'no option is drawn twice');
  for (const option of CONFIG_OPTIONS) {
    const home = homeOfAstroOption(option.id);
    assert.equal(CONFIG_SCREEN_OPTIONS.includes(option.id), home === 'config', `${option.id} is drawn by Config only when Config is its home (${home})`);
  }
  assert.ok(!CONFIG_SCREEN_OPTIONS.includes('fonts'), 'fonts live in the Fonts panel only');
  assert.ok(!CONFIG_SCREEN_OPTIONS.includes('redirects'), 'redirects live in the Redirects panel only');
  assert.ok(CONFIG_SCREEN_OPTIONS.includes('site'), 'the web address lives in Config');
});

test('Config is small topics: each dialog one short list, every language setting in Languages', () => {
  const options = (group: string): readonly string[] =>
    (CONFIG_SECTIONS.find((section) => section.group === group)?.primary ?? []).flatMap((cluster) => cluster.options);
  assert.deepEqual(options('site'), ['site', 'base', 'trailingSlash', 'build.format']);
  assert.deepEqual(options('hosting'), ['output', 'adapter', 'integrations']);
  assert.ok(options('i18n').includes('i18n.locales') && options('i18n').includes('i18n.defaultLocale'));
  assert.ok(options('building').includes('compressHTML') && options('folders').includes('outDir'));
  assert.ok(!CONFIG_SECTIONS.some((section) => ['env', 'build'].includes(String(section.group))), 'no Build or Environment section');
  for (const section of CONFIG_SECTIONS) {
    for (const cluster of [...section.primary, ...section.more]) {
      assert.equal(cluster.options.length, 1, `${section.group}: one option per row, no drill-in group (${cluster.id})`);
    }
  }
  assert.equal(homeOfAstroOption('env.schema'), 'secrets', 'the schema lives with the .env values');
  assert.equal(homeOfAstroOption('env.validateSecrets'), 'secrets');
  assert.ok(!CONFIG_SCREEN_OPTIONS.includes('env.schema') && !CONFIG_SCREEN_OPTIONS.includes('env.validateSecrets'));
});

test('a prerequisite write is never by the setting’s own home, and every one names a homed setting', () => {
  assert.deepEqual(prerequisiteProblems(SETTING_PREREQUISITES), []);
  assert.deepEqual(prerequisiteProblems([{ setting: 'astro:site', panel: 'config' }]), [{ setting: 'astro:site', panel: 'config' }]);
  assert.deepEqual(prerequisiteProblems([{ setting: 'file:nowhere', panel: 'sitemap' }]), [{ setting: 'file:nowhere', panel: 'sitemap' }]);
});

test('every "More options" fold hides at least the minimum, unless a reason is written down', () => {
  assert.equal(MORE_OPTIONS_FIELDS_MIN, 4);
  for (const section of CONFIG_SECTIONS) {
    const hidden = section.more.flatMap((cluster) => cluster.options).length;
    assert.ok(hidden === 0 || hidden >= MORE_OPTIONS_FIELDS_MIN || SMALL_FOLD_REASONS[section.group] !== undefined, `${section.group} folds ${hidden}`);
    assert.equal(foldProblem(section), undefined);
  }
  for (const reason of Object.values(SMALL_FOLD_REASONS)) {
    assert.ok(typeof reason === 'string' && reason.length > 20, 'a small fold’s reason is written out');
  }
  assert.equal(foldProblem({ group: 'site', primary: [], more: [{ id: 'compressHTML', options: ['compressHTML'] }] }), 'too-few');
});

test('every setting Config draws has a tip, or is marked as deliberately raw with a reason', () => {
  const keys = new Set(Object.keys(english));
  for (const id of CONFIG_SCREEN_OPTIONS) {
    const option = configOption(id);
    assert.ok(option !== undefined, id);
    const help = helpSourceOf(option);
    if (help.kind === 'words') {
      assert.ok(keys.has(help.key), `${id}: its tip ${help.key} has English words`);
      assert.ok(String(Reflect.get(english, help.key)).length > 10, `${id}: its tip says something`);
    } else {
      assert.equal(help.reason, UNCURATED_HELP_REASON);
      assert.ok(help.reason.length > 20);
    }
  }
});
