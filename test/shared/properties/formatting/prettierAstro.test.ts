// Goal: Prettier formats `.astro` only through prettier-plugin-astro, installed and registered in the project's own
// config. The state reads every config form (JSON, YAML, code, the package.json key, a shared config package), and the
// plan to register the plugin keeps the config's own form: JSON files and the package.json key are edited in place with
// their indentation, a project with no config gets the plugin's recommended .prettierrc, and a config written as code,
// YAML or TOML is never rewritten: its lines come back to show, in that file's syntax.
// Method: FormatterFacts built by hand for each form, the plan applied and parsed back.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { astroConfigured, planAstroConfig, prettierAstroState, ASTRO_PLUGIN } from '#dist/shared/properties/formatting/prettierAstro.js';
import type { FormatterFacts } from '#dist/shared/properties/formatting/formatterDetection.js';

// The fields a case sets; the rest take the defaults below.
type FactFields = { readonly [Key in keyof FormatterFacts]?: FormatterFacts[Key] };

function facts(partial: FactFields): FormatterFacts {
  return { rootNames: [], packageJson: {}, configTexts: {}, installed: { prettier: '3.10.2' }, ...partial };
}
const installed = { prettier: '3.10.2', [ASTRO_PLUGIN]: '1.1.2' };

test('the state: not installed, installed but not in the config, ready', () => {
  const json = { rootNames: ['.prettierrc'], configTexts: { '.prettierrc': `{ "plugins": ["${ASTRO_PLUGIN}"] }` } };
  assert.equal(prettierAstroState(facts(json)), 'not-installed');
  assert.equal(prettierAstroState(facts({ installed, rootNames: ['.prettierrc'], configTexts: { '.prettierrc': '{}' } })), 'not-configured');
  assert.equal(prettierAstroState(facts({ ...json, installed })), 'ready');
  const code = { rootNames: ['prettier.config.mjs'], configTexts: { 'prettier.config.mjs': `export default { plugins: ['${ASTRO_PLUGIN}'] };` } };
  assert.equal(astroConfigured(facts(code)), true);
  assert.equal(astroConfigured(facts({ packageJson: { prettier: { plugins: [ASTRO_PLUGIN] } } })), true);
  assert.equal(astroConfigured(facts({ packageJson: { prettier: '@company/prettier-config' } })), true, 'a shared config is trusted');
  assert.equal(astroConfigured(facts({ packageJson: { prettier: { semi: false } } })), false);
});

test('a JSON config is edited in place, keeping its indentation and its own options', () => {
  const source = '{\n\t"semi": false,\n\t"plugins": ["prettier-plugin-tailwindcss"]\n}\n';
  const plan = planAstroConfig(facts({ installed, rootNames: ['.prettierrc.json'], configTexts: { '.prettierrc.json': source } }), undefined);
  assert.equal(plan.kind, 'write');
  assert.ok(plan.kind === 'write');
  assert.equal(plan.file, '.prettierrc.json');
  assert.match(plan.text, /^\{\n\t"semi": false,/);
  assert.deepEqual(JSON.parse(plan.text), {
    semi: false,
    plugins: ['prettier-plugin-tailwindcss', ASTRO_PLUGIN],
    overrides: [{ files: '*.astro', options: { parser: 'astro' } }],
  });
});

test('the package.json key is edited; no config at all gets the recommended .prettierrc', () => {
  const manifest = '{\n  "name": "site",\n  "prettier": { "semi": false }\n}\n';
  const keyed = planAstroConfig(facts({ installed, packageJson: { name: 'site', prettier: { semi: false } } }), manifest);
  assert.ok(keyed.kind === 'write');
  assert.equal(keyed.file, 'package.json');
  assert.deepEqual(JSON.parse(keyed.text), {
    name: 'site',
    prettier: { semi: false, plugins: [ASTRO_PLUGIN], overrides: [{ files: '*.astro', options: { parser: 'astro' } }] },
  });
  const none = planAstroConfig(facts({ installed, packageJson: { devDependencies: { prettier: '3' } } }), '{ "devDependencies": { "prettier": "3" } }');
  assert.ok(none.kind === 'write');
  assert.equal(none.file, '.prettierrc');
  assert.deepEqual(JSON.parse(none.text), { plugins: [ASTRO_PLUGIN], overrides: [{ files: '*.astro', options: { parser: 'astro' } }] });
});

test('code, YAML and TOML configs are never rewritten: their lines come back to show', () => {
  const cases = [
    ['prettier.config.mjs', 'export default { semi: false };\n', 'javascript'],
    ['.prettierrc', 'semi: false\n', 'yaml'],
    ['.prettierrc.yaml', 'semi: false\n', 'yaml'],
    ['.prettierrc.toml', 'semi = false\n', 'toml'],
  ] as const;
  for (const [file, source, language] of cases) {
    const plan = planAstroConfig(facts({ installed, rootNames: [file], configTexts: { [file]: source } }), undefined);
    assert.ok(plan.kind === 'manual', file);
    assert.equal(plan.file, file);
    assert.equal(plan.language, language);
    assert.ok(plan.snippet.includes(ASTRO_PLUGIN));
    assert.ok(plan.snippet.includes('astro'));
  }
  assert.deepEqual(planAstroConfig(facts({ installed, packageJson: { prettier: { plugins: [ASTRO_PLUGIN] } } }), undefined), { kind: 'configured' });
});
