// Goal: the plan of every lint-audits operation is right before a byte is written (docs/lint-audits.md, "Changing
// audits"): a rule is edited where it is written; one written as code is refused `set-in-code`; a new rule goes into
// Stacki's include (ESLint flat, Stylelint, a Lighthouse CI config written as code) or in place (a Lighthouse CI or a
// legacy ESLint data config); a recommended rule the project already sets, at any severity, is skipped, never replaced;
// and with no config at all Stacki creates one that reads the include.
// Methodology: hand-built LintConfigModels (what main reads from a project) through planRuleOperation, a pure function.
import { LINT_GENERATED_GLOBS } from '#dist/shared/properties/lintAudits/lintGenerated.js';
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  chosenSeverity,
  eslintLoaderText,
  eslintPluginPackage,
  planRuleOperation,
  ruleEntry,
  stackiFilesNow,
  type LintConfigModel,
} from '#dist/shared/properties/lintAudits/lintRulePlan.js';
import { RECOMMENDED_AUDITS, packagesFor, recommendedAudit, recommendedFor } from '#dist/shared/properties/lintAudits/lintRecommended.js';

type Model = LintConfigModel;

function model(fields: Partial<Model> & Pick<Model, 'tool'>): Model {
  return {
    config: undefined,
    eslintSystem: 'flat',
    managed: undefined,
    effective: new Map(),
    stylelintDefaultSeverity: 'error',
    eslintPlugins: new Set(),
    ...fields,
  };
}

function textOf(plan: ReturnType<typeof planRuleOperation>, file: string): string {
  assert.ok(plan.ok, JSON.stringify(plan));
  const found = plan.value.files.find((entry) => entry.file === file);
  assert.ok(found !== undefined && found.kind === 'text', `${file} is written whole`);
  return found.text;
}

// The raw-value entry as it is written (the old built-in Raw value check's defaults, docs/lint-audits.md).
const RAW_VALUE_PROPERTIES = ['/^(margin|padding|gap|row-gap|column-gap)/i', '/^(font-size|line-height|letter-spacing|border-radius)$/i'];
const RAW_VALUE_FINE = [
  '0',
  'auto',
  'inherit',
  'initial',
  'unset',
  'none',
  'normal',
  '100%',
  '1',
  '1px',
  '/^-?(\\d+\\.?\\d*|\\.\\d+)em$/i',
  '/^-?(0+\\.?0*|\\.0+)[a-z%]*$/i',
];

test('ESLint flat config: recommended rules go into the include and its loader; the config needs wiring', () => {
  const flat = model({
    tool: 'eslint',
    config: { form: 'code', file: 'eslint.config.mjs' },
    effective: new Map([['no-console', { severity: 'warning', options: [] }]]),
  });
  const plan = planRuleOperation(flat, { kind: 'add-recommended', tool: 'eslint', ids: ['image-alt-text', 'no-console', 'no-browser-dialogs'] });
  assert.ok(plan.ok);
  assert.equal(plan.value.needsWiring, true);
  // The project's own no-console (a warning) is reported, not replaced.
  assert.deepEqual(plan.value.skipped, [{ ruleId: 'no-console', reason: 'already-set', severity: 'warning' }]);
  const include: unknown = JSON.parse(textOf(plan, 'eslint.stacki.json'));
  assert.deepEqual(include, { rules: { 'astro/jsx-a11y/alt-text': 'error', 'no-alert': 'error' } });
  const loader = textOf(plan, 'eslint.stacki.mjs');
  assert.match(loader, /import pluginAstro from 'eslint-plugin-astro';/);
  assert.match(loader, /\.\.\.pluginAstro\.configs\.base,/);
  assert.match(loader, /plugins: \{ "astro": pluginAstro \}, rules: settings\.rules/);
  assert.equal(
    plan.value.files.some((file) => file.file === 'eslint.config.mjs'),
    false,
    'the config written as code is never in the plan itself',
  );
});

test('a rule off in the project counts as set: it is skipped with severity off', () => {
  const flat = model({
    tool: 'eslint',
    config: { form: 'code', file: 'eslint.config.js' },
    effective: new Map([['no-alert', { severity: 'off', options: [] }]]),
  });
  const plan = planRuleOperation(flat, { kind: 'add-recommended', tool: 'eslint', ids: ['no-browser-dialogs'] });
  assert.ok(plan.ok);
  assert.deepEqual(plan.value.skipped, [{ ruleId: 'no-alert', reason: 'already-set', severity: 'off' }]);
  assert.deepEqual(plan.value.files, []);
});

test('no config at all: Stacki creates one that reads its include, so nothing needs wiring', () => {
  const eslint = planRuleOperation(model({ tool: 'eslint' }), { kind: 'add-recommended', tool: 'eslint', ids: ['no-debugger'] });
  assert.equal(textOf(eslint, 'eslint.config.mjs'), "import stackiAudits from './eslint.stacki.mjs';\n\nexport default [...stackiAudits];\n");
  assert.ok(eslint.ok);
  assert.equal(eslint.value.needsWiring, false);
  const stylelint = planRuleOperation(model({ tool: 'stylelint' }), { kind: 'add-recommended', tool: 'stylelint', ids: ['no-important'] });
  assert.deepEqual(JSON.parse(textOf(stylelint, '.stylelintrc.json')), { extends: ['./stylelint.stacki.json'] });
  const lighthouse = planRuleOperation(model({ tool: 'lighthouse' }), { kind: 'add-recommended', tool: 'lighthouse', ids: ['seo-score'] });
  assert.deepEqual(JSON.parse(textOf(lighthouse, 'lighthouserc.json')), { ci: { assert: { assertions: { 'categories:seo': ['error', { minScore: 0.9 }] } } } });
});

test('Stylelint: the include loads the plugins its rules need and reads .astro <style> blocks', () => {
  const plan = planRuleOperation(model({ tool: 'stylelint', config: { form: 'data', file: '.stylelintrc.json', format: 'json', data: {} } }), {
    kind: 'add-recommended',
    tool: 'stylelint',
    ids: ['sizes-use-variables', 'no-hex-colours'],
  });
  assert.ok(plan.ok);
  assert.equal(plan.value.needsWiring, true);
  const include: unknown = JSON.parse(textOf(plan, 'stylelint.stacki.json'));
  assert.deepEqual(include, {
    plugins: ['stylelint-declaration-strict-value'],
    ignoreFiles: LINT_GENERATED_GLOBS,
    overrides: [{ files: ['**/*.astro', '**/*.html'], customSyntax: 'postcss-html' }],
    rules: {
      'scale-unlimited/declaration-strict-value': [RAW_VALUE_PROPERTIES, { ignoreValues: RAW_VALUE_FINE, severity: 'warning' }],
      'color-no-hex': [true, { severity: 'warning' }],
    },
  });
});

test('Lighthouse CI data config: assertions are written in place, key by key', () => {
  const config = { form: 'data' as const, file: 'lighthouserc.json', format: 'json' as const, data: { ci: { assert: { assertions: {} } } } };
  const plan = planRuleOperation(model({ tool: 'lighthouse', config }), {
    kind: 'add-recommended',
    tool: 'lighthouse',
    ids: ['largest-paint', 'layout-shift'],
  });
  assert.ok(plan.ok);
  assert.equal(plan.value.needsWiring, false);
  assert.deepEqual(plan.value.files, [
    {
      kind: 'data',
      file: 'lighthouserc.json',
      format: 'json',
      prefix: [],
      edits: [
        { path: ['ci', 'assert', 'assertions', 'largest-contentful-paint'], value: ['warn', { maxNumericValue: 2500 }] },
        { path: ['ci', 'assert', 'assertions', 'cumulative-layout-shift'], value: ['warn', { maxNumericValue: 0.1 }] },
      ],
    },
  ]);
});

test('legacy .eslintrc: core rules in place (package.json under eslintConfig); a plugin it does not load is unsupported', () => {
  const config = { form: 'data' as const, file: 'package.json', format: 'package-json' as const, data: { eslintConfig: { rules: {} } } };
  const legacy = model({ tool: 'eslint', eslintSystem: 'eslintrc', config });
  const core = planRuleOperation(legacy, { kind: 'add-recommended', tool: 'eslint', ids: ['no-eval'] });
  assert.ok(core.ok);
  assert.deepEqual(core.value.files, [
    { kind: 'data', file: 'package.json', format: 'package-json', prefix: ['eslintConfig'], edits: [{ path: ['rules', 'no-eval'], value: 'error' }] },
  ]);
  const plugin = planRuleOperation(legacy, { kind: 'add-recommended', tool: 'eslint', ids: ['image-alt-text'] });
  assert.deepEqual(plugin, { ok: false, error: { code: 'unsupported', detail: 'astro' } });
  const loaded = planRuleOperation({ ...legacy, eslintPlugins: new Set(['astro']) }, { kind: 'add-recommended', tool: 'eslint', ids: ['image-alt-text'] });
  assert.ok(loaded.ok);
});

test('edits go where the rule is written; code is refused; an unknown rule is refused', () => {
  const config = { form: 'data' as const, file: '.stylelintrc.yaml', format: 'yaml' as const, data: { rules: { 'color-named': 'never' } } };
  const managed = { file: 'stylelint.stacki.json', data: { rules: { 'color-no-hex': true } }, referenced: true };
  const effective = new Map([
    ['color-named', { severity: 'error' as const, options: ['never'] }],
    ['color-no-hex', { severity: 'error' as const, options: [true] }],
    ['max-nesting-depth', { severity: 'error' as const, options: [2] }],
  ]);
  const styles = model({ tool: 'stylelint', config, managed, effective });
  const inData = planRuleOperation(styles, { kind: 'set-severity', tool: 'stylelint', ruleId: 'color-named', severity: 'warning' });
  assert.ok(inData.ok);
  assert.deepEqual(inData.value.files, [
    {
      kind: 'data',
      file: '.stylelintrc.yaml',
      format: 'yaml',
      prefix: [],
      edits: [{ path: ['rules', 'color-named'], value: ['never', { severity: 'warning' }] }],
    },
  ]);
  const inInclude = planRuleOperation(styles, { kind: 'remove-rule', tool: 'stylelint', ruleId: 'color-no-hex' });
  assert.ok(inInclude.ok);
  assert.deepEqual(JSON.parse(textOf(inInclude, 'stylelint.stacki.json')), {
    ignoreFiles: LINT_GENERATED_GLOBS,
    overrides: [{ files: ['**/*.astro', '**/*.html'], customSyntax: 'postcss-html' }],
    rules: {},
  });
  assert.deepEqual(planRuleOperation(styles, { kind: 'set-severity', tool: 'stylelint', ruleId: 'max-nesting-depth', severity: 'off' }), {
    ok: false,
    error: { code: 'set-in-code', detail: '.stylelintrc.yaml' },
  });
  assert.deepEqual(planRuleOperation(styles, { kind: 'remove-rule', tool: 'stylelint', ruleId: 'nope' }), {
    ok: false,
    error: { code: 'unknown-rule', detail: 'nope' },
  });
  const options = planRuleOperation(styles, { kind: 'set-options', tool: 'stylelint', ruleId: 'color-named', options: ['always-where-possible'] });
  assert.ok(options.ok);
  assert.deepEqual(options.value.files[0]?.kind === 'data' ? options.value.files[0].edits : [], [
    { path: ['rules', 'color-named'], value: 'always-where-possible' },
  ]);
});

test('a custom rule is added like a recommended one; one already set is skipped', () => {
  const flat = model({
    tool: 'eslint',
    config: { form: 'code', file: 'eslint.config.js' },
    effective: new Map([['eqeqeq', { severity: 'error', options: [] }]]),
  });
  const added = planRuleOperation(flat, { kind: 'add-rule', tool: 'eslint', ruleId: 'curly', severity: 'warning', options: ['all'] });
  assert.deepEqual(JSON.parse(textOf(added, 'eslint.stacki.json')), { rules: { curly: ['warn', 'all'] } });
  const again = planRuleOperation(flat, { kind: 'add-rule', tool: 'eslint', ruleId: 'eqeqeq', severity: 'warning', options: [] });
  assert.ok(again.ok);
  assert.equal(again.value.skipped.length, 1);
});

test('the include keeps rules it already holds when one is added', () => {
  const managed = { file: 'eslint.stacki.json', data: { rules: { 'no-eval': 'error' } }, referenced: true };
  const flat = model({
    tool: 'eslint',
    config: { form: 'code', file: 'eslint.config.js' },
    managed,
    effective: new Map([['no-eval', { severity: 'error', options: [] }]]),
  });
  const plan = planRuleOperation(flat, { kind: 'add-recommended', tool: 'eslint', ids: ['no-debugger'] });
  assert.ok(plan.ok);
  assert.equal(plan.value.needsWiring, false);
  assert.deepEqual(JSON.parse(textOf(plan, 'eslint.stacki.json')), { rules: { 'no-eval': 'error', 'no-debugger': 'error' } });
});

test('chosen severities: each tool writes the choice in its own spelling; an id left out keeps the recommended one', () => {
  // ESLint: error → "warn"; the untouched no-browser-dialogs keeps its recommended "error".
  const eslint = planRuleOperation(model({ tool: 'eslint', config: { form: 'code', file: 'eslint.config.mjs' } }), {
    kind: 'add-recommended',
    tool: 'eslint',
    ids: ['image-alt-text', 'no-browser-dialogs'],
    severities: { 'image-alt-text': 'warning' },
  });
  assert.deepEqual(JSON.parse(textOf(eslint, 'eslint.stacki.json')), { rules: { 'astro/jsx-a11y/alt-text': 'warn', 'no-alert': 'error' } });
  assert.ok(eslint.ok);
  assert.equal(eslint.value.needsWiring, true, 'the wiring step is unchanged by a choice');
  // Stylelint: warning → error, the project's default severity, so the entry carries no severity key (the options stay);
  // the untouched no-hex-colours keeps "warning".
  const stylelint = planRuleOperation(model({ tool: 'stylelint', config: { form: 'data', file: '.stylelintrc.json', format: 'json', data: {} } }), {
    kind: 'add-recommended',
    tool: 'stylelint',
    ids: ['sizes-use-variables', 'no-hex-colours'],
    severities: { 'sizes-use-variables': 'error' },
  });
  const rules: unknown = JSON.parse(textOf(stylelint, 'stylelint.stacki.json'));
  assert.deepEqual(rules, {
    plugins: ['stylelint-declaration-strict-value'],
    ignoreFiles: LINT_GENERATED_GLOBS,
    overrides: [{ files: ['**/*.astro', '**/*.html'], customSyntax: 'postcss-html' }],
    rules: {
      'scale-unlimited/declaration-strict-value': [RAW_VALUE_PROPERTIES, { ignoreValues: RAW_VALUE_FINE }],
      'color-no-hex': [true, { severity: 'warning' }],
    },
  });
  // Stylelint with a project default of warning: a rule chosen as error says so.
  const warningDefault = planRuleOperation(model({ tool: 'stylelint', stylelintDefaultSeverity: 'warning' }), {
    kind: 'add-recommended',
    tool: 'stylelint',
    ids: ['no-important'],
    severities: { 'no-important': 'error' },
  });
  const warningInclude: unknown = JSON.parse(textOf(warningDefault, 'stylelint.stacki.json'));
  assert.deepEqual(warningInclude, {
    ignoreFiles: LINT_GENERATED_GLOBS,
    overrides: [{ files: ['**/*.astro', '**/*.html'], customSyntax: 'postcss-html' }],
    rules: { 'declaration-no-important': [true, { severity: 'error' }] },
  });
  // Lighthouse CI data config, in place: warning → "error", the assertion's options kept.
  const config = { form: 'data' as const, file: 'lighthouserc.json', format: 'json' as const, data: { ci: { assert: { assertions: {} } } } };
  const lighthouse = planRuleOperation(model({ tool: 'lighthouse', config }), {
    kind: 'add-recommended',
    tool: 'lighthouse',
    ids: ['largest-paint', 'layout-shift'],
    severities: { 'largest-paint': 'error' },
  });
  assert.ok(lighthouse.ok);
  const [file] = lighthouse.value.files;
  assert.ok(file !== undefined && file.kind === 'data');
  assert.deepEqual(file.edits, [
    { path: ['ci', 'assert', 'assertions', 'largest-contentful-paint'], value: ['error', { maxNumericValue: 2500 }] },
    { path: ['ci', 'assert', 'assertions', 'cumulative-layout-shift'], value: ['warn', { maxNumericValue: 0.1 }] },
  ]);
});

test('a chosen severity never replaces a rule the project already sets', () => {
  const flat = model({
    tool: 'eslint',
    config: { form: 'code', file: 'eslint.config.mjs' },
    effective: new Map([['no-console', { severity: 'warning', options: [] }]]),
  });
  const plan = planRuleOperation(flat, { kind: 'add-recommended', tool: 'eslint', ids: ['no-console'], severities: { 'no-console': 'error' } });
  assert.ok(plan.ok);
  assert.deepEqual(plan.value.skipped, [{ ruleId: 'no-console', reason: 'already-set', severity: 'warning' }]);
  assert.deepEqual(plan.value.files, []);
});

test('chosenSeverity reads only the choice map’s own keys', () => {
  assert.equal(chosenSeverity(undefined, 'no-console', 'warning'), 'warning');
  assert.equal(chosenSeverity({ 'no-console': 'error' }, 'no-console', 'warning'), 'error');
  assert.equal(chosenSeverity({ 'no-console': 'error' }, 'no-eval', 'warning'), 'warning');
  // `constructor` is on every object's prototype; it is not a choice.
  assert.equal(chosenSeverity({}, 'constructor', 'warning'), 'warning');
});

test('an id that is not recommended, or belongs to another tool, is refused', () => {
  const flat = model({ tool: 'eslint', config: { form: 'code', file: 'eslint.config.js' } });
  assert.deepEqual(planRuleOperation(flat, { kind: 'add-recommended', tool: 'eslint', ids: ['seo-score'] }), {
    ok: false,
    error: { code: 'unknown-recommended', detail: 'seo-score' },
  });
  assert.deepEqual(planRuleOperation(flat, { kind: 'add-recommended', tool: 'eslint', ids: ['nothing-like-this'] }), {
    ok: false,
    error: { code: 'unknown-recommended', detail: 'nothing-like-this' },
  });
});

test('rule entries in each tool spelling', () => {
  assert.equal(ruleEntry('eslint', 'warning', [], 'error'), 'warn');
  assert.deepEqual(ruleEntry('eslint', 'error', ['always'], 'error'), ['error', 'always']);
  assert.equal(ruleEntry('lighthouse', 'off', [{ minScore: 1 }], 'error'), 'off');
  assert.deepEqual(ruleEntry('lighthouse', 'warning', [], 'error'), ['warn']);
  assert.equal(ruleEntry('stylelint', 'off', [true], 'error'), JSON.parse('null'));
  assert.equal(ruleEntry('stylelint', 'error', [true], 'error'), true);
  assert.deepEqual(ruleEntry('stylelint', 'warning', [true, { severity: 'error', ignore: ['x'] }], 'error'), [true, { ignore: ['x'], severity: 'warning' }]);
});

test('the loader imports each plugin by ESLint naming convention and nothing for core rules', () => {
  assert.equal(eslintPluginPackage('astro'), 'eslint-plugin-astro');
  assert.equal(eslintPluginPackage('@scope'), '@scope/eslint-plugin');
  assert.equal(eslintPluginPackage('@scope/name'), '@scope/eslint-plugin-name');
  const core = eslintLoaderText({ 'no-eval': 'error' });
  assert.doesNotMatch(core, /^import plugin/m);
  assert.match(core, /\{ rules: settings\.rules \}/);
});

test('No placeholder text is that entry only with its own options, and its loader parses .astro templates', () => {
  const entry = recommendedAudit('no-placeholder-content');
  assert.ok(entry !== undefined);
  assert.equal(entry.ruleId, 'no-restricted-syntax');
  assert.equal(recommendedFor('eslint', 'no-restricted-syntax', entry.options)?.id, 'no-placeholder-content');
  // A project's own restricted syntax is never shown with this entry's title.
  assert.equal(recommendedFor('eslint', 'no-restricted-syntax', [{ selector: 'ForInStatement', message: 'No for-in.' }]), undefined);
  assert.equal(recommendedFor('eslint', 'no-restricted-syntax', []), undefined);
  // An entry known by its rule id is known whatever its options.
  assert.equal(recommendedFor('eslint', 'no-console', [{ allow: ['warn'] }])?.id, 'no-console');
  const astroLoader = eslintLoaderText({ 'no-restricted-syntax': ['error', ...entry.options] });
  assert.match(astroLoader, /^import pluginAstro from 'eslint-plugin-astro';$/m);
  assert.match(astroLoader, /\.\.\.pluginAstro\.configs\.base,/);
  const ownLoader = eslintLoaderText({ 'no-restricted-syntax': ['error', { selector: 'ForInStatement' }] });
  assert.doesNotMatch(ownLoader, /eslint-plugin-astro|configs\.base/, 'a project rule never imports a plugin it may not have');
  const added = planRuleOperation(model({ tool: 'eslint' }), { kind: 'add-recommended', tool: 'eslint', ids: ['no-placeholder-content'] });
  assert.match(textOf(added, 'eslint.stacki.mjs'), /pluginAstro\.configs\.base/);
  assert.deepEqual(
    packagesFor('eslint', [entry]).map((item) => item.name),
    ['eslint', 'eslint-plugin-astro', '@typescript-eslint/parser', 'typescript'],
  );
});

test('the loader ignores generated folders and reads TypeScript only when the project has the parser', () => {
  const loader = eslintLoaderText({ 'astro/jsx-a11y/alt-text': 'error' });
  assert.match(loader, /\{ ignores: \[".astro\/\*\*","dist\/\*\*","node_modules\/\*\*",".stacki\/\*\*"/);
  // Imported tolerantly: a project without the parser (JavaScript only, or set up before it was recommended) still loads.
  assert.match(loader, /await import\('@typescript-eslint\/parser'\)\.then\(\(module\) => module\.default \?\? module, \(\) => undefined\)/);
  assert.match(loader, /typescript === undefined \? \[\] : \[\{ files: \['\*\*\/\*\.\{ts,tsx,mts,cts\}'\], languageOptions: \{ parser: typescript \} \}\]/);
  assert.doesNotMatch(loader, /project:/, 'syntax only: no type-aware linting, no tsconfig needed');
  assert.ok(loader.indexOf('ignores') < loader.indexOf('configs.base'), 'the ignores come first');
  // Every entry that reads .astro brings the parser and TypeScript, so a TypeScript frontmatter parses.
  for (const entry of RECOMMENDED_AUDITS.filter((candidate) => candidate.needs.includes('eslint-plugin-astro'))) {
    assert.ok(entry.needs.includes('@typescript-eslint/parser'), entry.id);
    assert.ok(entry.needs.includes('typescript'), entry.id);
  }
});

test('Stylelint\u2019s include ignores generated folders and keeps globs the person added', () => {
  const managed = { file: 'stylelint.stacki.json', data: { ignoreFiles: ['legacy/**', 'dist/**'], rules: { 'color-no-hex': true } }, referenced: true };
  const plan = planRuleOperation(model({ tool: 'stylelint', config: { file: '.stylelintrc.json', form: 'data', format: 'json', data: {} }, managed }), {
    kind: 'set-severity',
    tool: 'stylelint',
    ruleId: 'color-no-hex',
    severity: 'warning',
  });
  const include: unknown = JSON.parse(textOf(plan, 'stylelint.stacki.json'));
  assert.ok(typeof include === 'object' && include !== null);
  assert.deepEqual(Reflect.get(include, 'ignoreFiles'), [...LINT_GENERATED_GLOBS, 'legacy/**'], 'merged, never replaced, each once');
});

test('Stacki\u2019s files now: what this version writes for the rules they hold, nothing without a file of Stacki\u2019s', () => {
  const managed = { file: 'eslint.stacki.json', data: { rules: { 'no-eval': 'error' } }, referenced: true };
  const config = { file: 'eslint.config.mjs', form: 'code' } as const;
  const files = stackiFilesNow(model({ tool: 'eslint', config, managed }));
  assert.deepEqual(
    files.map((file) => file.file),
    ['eslint.stacki.json', 'eslint.stacki.mjs'],
  );
  assert.equal(files[1]?.text, eslintLoaderText({ 'no-eval': 'error' }));
  assert.deepEqual(stackiFilesNow(model({ tool: 'eslint', config })), [], 'no file of Stacki\u2019s, nothing to update');
  assert.deepEqual(stackiFilesNow(model({ tool: 'eslint', managed })), [], 'no config: Stacki creates one when it adds');
});

test('every recommended entry is addable alone: one entry per rule id, with pinned packages', () => {
  const ids = new Set<string>();
  for (const entry of RECOMMENDED_AUDITS) {
    const key = `${entry.tool} ${entry.ruleId}`;
    assert.equal(ids.has(key), false, `${key} is recommended once`);
    ids.add(key);
    assert.ok(entry.title.length > 0 && entry.why.endsWith('.'), entry.id);
    const packages = packagesFor(entry.tool, [entry]);
    assert.ok(
      packages.every((item) => /^\d+\.\d+\.\d+$/.test(item.version)),
      entry.id,
    );
    const alone = planRuleOperation(model({ tool: entry.tool }), { kind: 'add-recommended', tool: entry.tool, ids: [entry.id] });
    assert.ok(alone.ok, entry.id);
    assert.ok(alone.value.files.length > 0, entry.id);
  }
});
