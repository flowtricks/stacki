// Goal: the language pickers (src/features/configOptions/locales.ts, ConfigLocales.tsx) let a designer find a
// language by its English name, its own name or its code, name every listed code from the platform (no bundled
// table), keep a site's languages in code order, and accept a custom code only when it is a well-formed BCP 47 tag
// that Astro's language rule takes too.
// Method: the real module, bundled by the app's bundler (rendererModule.js), on valid and invalid input; the picker's
// search is the shared Dropdown's, which matches a row's words and keywords, so the keywords are checked directly.
const test = require('node:test');
const assert = require('node:assert/strict');
const loadRenderer = require('../../helpers/rendererModule.js');

const { LOCALE_CODES, customLocale, localeKeywords, localeLabel, localeNames, sortedLocales } = loadRenderer('src/features/configOptions/locales.ts');
const { localeOption } = loadRenderer('src/features/configOptions/ConfigLocales.tsx');

test('every listed code has names from the platform, regional and script variants included', () => {
  assert.ok(LOCALE_CODES.length > 80, 'a full list');
  for (const code of ['pt-BR', 'pt-PT', 'zh-Hans', 'zh-Hant', 'es-419', 'en-GB']) {
    assert.ok(LOCALE_CODES.includes(code), code);
  }
  assert.equal(new Set(LOCALE_CODES).size, LOCALE_CODES.length, 'each code once');
  for (const code of LOCALE_CODES) {
    const names = localeNames(code);
    assert.ok(names.english.length > 0 && names.native.length > 0, code);
  }
  assert.equal(localeLabel(localeNames('fr')), 'French · français');
  assert.equal(localeLabel(localeNames('en')), 'English', 'one name when both are the same');
});

test('a row is found by its English name, its own name or its code', () => {
  const row = localeOption('fr');
  assert.equal(row.value, 'fr');
  assert.equal(row.hint, 'fr', 'the code, muted after the names');
  const words = `${row.label} ${row.keywords}`.toLowerCase();
  for (const query of ['french', 'français', 'fr']) {
    assert.ok(words.includes(query), query);
  }
  const brazil = `${localeOption('pt-BR').label} ${localeOption('pt-BR').keywords}`.toLowerCase();
  assert.ok(brazil.includes('pt-br') && brazil.includes('brazil'), brazil);
  assert.ok(localeKeywords(localeNames('ja')).includes('日本語'), 'the native name is searchable');
});

test('a custom code is kept only when it is a language tag Astro takes', () => {
  assert.equal(customLocale('pt-BR'), 'pt-BR');
  assert.equal(customLocale('  zh-Hant '), 'zh-Hant');
  assert.equal(customLocale('gsw'), 'gsw', 'a code the list lacks');
  for (const bad of ['', ' ', 'english', 'x', 'en_', 'fr--CA', '12', 'en-US-x-twain-extra-long-subtag']) {
    assert.equal(customLocale(bad), undefined, JSON.stringify(bad));
  }
});

test('a site’s languages are kept in code order, each once', () => {
  assert.deepEqual(sortedLocales(['fr', 'en', 'pt-BR', 'en']), ['en', 'fr', 'pt-BR']);
  assert.deepEqual(sortedLocales([]), []);
});
