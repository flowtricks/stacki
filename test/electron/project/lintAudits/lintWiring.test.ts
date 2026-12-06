// Goal: the wiring of a config written as code is exactly the one or two lines Stacki shows (docs/lint-audits.md,
// "Needs wiring"), placed where the tool reads them, with every other byte of the person's file kept; a shape Stacki
// does not recognize is `manual` and carries no rewritten text. Stylelint's data configs get one `extends` entry.
// Methodology: config texts in each common shape through codeWiring / stylelintDataWiring, comparing whole outputs.
import assert from 'node:assert/strict';
import test from 'node:test';
import { codeWiring, stylelintDataWiring } from '#dist/electron/project/lintAudits/lintWiring.js';

test('ESLint flat config: an import after the last import, and the spread last in the exported list', () => {
  const text = "import js from '@eslint/js';\n\nexport default [\n  js.configs.recommended,\n  { rules: { eqeqeq: 'error' } }\n];\n";
  const step = codeWiring('eslint', 'eslint.config.mjs', text);
  assert.equal(step.wiring.mode, 'apply');
  assert.equal(
    step.after,
    "import js from '@eslint/js';\nimport stackiAudits from './eslint.stacki.mjs';\n\nexport default [\n  js.configs.recommended,\n  { rules: { eqeqeq: 'error' } },\n  ...stackiAudits\n];\n",
  );
});

test('ESLint: defineConfig([…]), tseslint.config(a, b), one-line lists and CommonJS', () => {
  const define = codeWiring('eslint', 'eslint.config.js', "import { defineConfig } from 'eslint/config';\nexport default defineConfig([{ rules: {} }]);\n");
  assert.equal(
    define.after,
    "import { defineConfig } from 'eslint/config';\nimport stackiAudits from './eslint.stacki.mjs';\nexport default defineConfig([{ rules: {} }, ...stackiAudits]);\n",
  );
  const variadic = codeWiring('eslint', 'eslint.config.mjs', "import tseslint from 'typescript-eslint';\nexport default tseslint.config(a, b);\n");
  assert.equal(
    variadic.after,
    "import tseslint from 'typescript-eslint';\nimport stackiAudits from './eslint.stacki.mjs';\nexport default tseslint.config(a, b, stackiAudits);\n",
  );
  const empty = codeWiring('eslint', 'eslint.config.mjs', 'export default [];\n');
  assert.equal(empty.after, "import stackiAudits from './eslint.stacki.mjs';\n\nexport default [...stackiAudits];\n");
  const common = codeWiring('eslint', 'eslint.config.cjs', "const js = require('@eslint/js');\nmodule.exports = [js.configs.recommended];\n");
  assert.equal(
    common.after,
    "const js = require('@eslint/js');\nconst stackiAudits = require('./eslint.stacki.mjs').default;\nmodule.exports = [js.configs.recommended, ...stackiAudits];\n",
  );
});

test('a config Stacki cannot place lines in is manual: the snippet only, no rewritten text', () => {
  const step = codeWiring('eslint', 'eslint.config.mjs', 'const config = build();\nexport default config;\n');
  assert.equal(step.wiring.mode, 'manual');
  assert.equal(step.after, undefined);
  assert.match(step.wiring.snippet, /import stackiAudits from '\.\/eslint\.stacki\.mjs';/);
  assert.equal(codeWiring('stylelint', 'stylelint.config.js', "export default { extends: 'stylelint-config-standard' };\n").wiring.mode, 'manual');
  assert.equal(codeWiring('lighthouse', 'lighthouserc.js', 'module.exports = { ci: { collect: {} } };\n').wiring.mode, 'manual');
});

test('Stylelint config as code: the include joins `extends`, or `extends` is added first', () => {
  const list = codeWiring('stylelint', 'stylelint.config.mjs', "export default {\n  extends: ['stylelint-config-standard'],\n  rules: {},\n};\n");
  assert.equal(list.after, "export default {\n  extends: ['stylelint-config-standard', './stylelint.stacki.json'],\n  rules: {},\n};\n");
  const none = codeWiring('stylelint', '.stylelintrc.cjs', 'module.exports = {\n  rules: {},\n};\n');
  assert.equal(none.after, "module.exports = {\n  extends: ['./stylelint.stacki.json'],\n  rules: {},\n};\n");
});

test('Lighthouse CI config as code: the include’s assertions spread first, so the person’s own win', () => {
  const text = "module.exports = {\n  ci: {\n    assert: {\n      assertions: {\n        'categories:seo': 'off',\n      },\n    },\n  },\n};\n";
  const step = codeWiring('lighthouse', 'lighthouserc.cjs', text);
  assert.equal(
    step.after,
    "const stackiLighthouse = require('./lighthouserc.stacki.json');\n\nmodule.exports = {\n  ci: {\n    assert: {\n      assertions: {\n        ...stackiLighthouse.ci.assert.assertions,\n        'categories:seo': 'off',\n      },\n    },\n  },\n};\n",
  );
});

test('Stylelint data configs: one more `extends` entry, under package.json’s key when it lives there', () => {
  assert.deepEqual(stylelintDataWiring('.stylelintrc.json', 'json', { rules: {} }).edit, { path: ['extends'], value: ['./stylelint.stacki.json'] });
  assert.deepEqual(stylelintDataWiring('.stylelintrc.yaml', 'yaml', { extends: ['a', 'b'] }).edit, { path: ['extends', 2], value: './stylelint.stacki.json' });
  assert.deepEqual(stylelintDataWiring('.stylelintrc.json', 'json', { extends: 'a' }).edit, { path: ['extends'], value: ['a', './stylelint.stacki.json'] });
  const inPackage = stylelintDataWiring('package.json', 'package-json', { stylelint: { extends: [] } });
  assert.deepEqual(inPackage.prefix, ['stylelint']);
  assert.deepEqual(inPackage.edit, { path: ['extends', 0], value: './stylelint.stacki.json' });
});
