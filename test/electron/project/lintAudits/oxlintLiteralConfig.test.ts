// Goal: Oxlint's configs are read and edited in place as docs/lint-audits.md ("Oxlint") promises: `.oxlintrc.json` with
// comments and trailing commas reads as data; a Vite+ `lint` block reads as data only while it and its `rules` are
// plain values, and as code otherwise (a spread, a variable, a call, a function config); an edit changes only the span of
// the one property it touches (insert, change, remove), in the file's own quotes, indentation and trailing commas, with
// every comment kept; and an edit whose path meets code is refused, the file untouched.
// Methodology: whole-file round trips through readOxlintLiteral and editOxlintLiteral (pure, no disk), each expected
// text written out in full so any stray byte fails.
import assert from 'node:assert/strict';
import test from 'node:test';
import { editOxlintLiteral, readOxlintLiteral } from '#dist/electron/project/lintAudits/oxlintLiteralConfig.js';

const VITE = `import { defineConfig } from 'vite-plus';

export default defineConfig({
  // Vite+ keeps Oxlint here.
  lint: {
    ignorePatterns: ['dist/**'],
    rules: {
      'no-debugger': 'error', // stop the page
      eqeqeq: ['warn', 'smart'],
    },
  },
});
`;

function edited(text: string, kind: 'jsonc' | 'vite-lint', file: string, prefix: readonly string[], edits: Parameters<typeof editOxlintLiteral>[4]): string {
  const result = editOxlintLiteral(text, kind, file, prefix, edits);
  assert.ok(result.ok, JSON.stringify(result));
  return result.value;
}

test('a Vite+ lint block of plain values reads as its rules', () => {
  assert.deepEqual(readOxlintLiteral(VITE, 'vite-lint', 'vite.config.ts'), {
    kind: 'data',
    value: { rules: { 'no-debugger': 'error', eqeqeq: ['warn', 'smart'] } },
  });
  assert.deepEqual(readOxlintLiteral('export default { lint: {} };\n', 'vite-lint', 'vite.config.mjs'), { kind: 'data', value: {} });
  assert.deepEqual(readOxlintLiteral("module.exports = { lint: { rules: { 'no-alert': 2 } } };\n", 'vite-lint', 'vite.config.cjs'), {
    kind: 'data',
    value: { rules: { 'no-alert': 2 } },
  });
  assert.deepEqual(readOxlintLiteral('export default defineConfig({ plugins: [react()] });\n', 'vite-lint', 'vite.config.ts'), {
    kind: 'no-lint',
    editable: true,
  });
});

test('a lint block built with code reads as code: spreads, variables, calls, functions, computed names', () => {
  const code = [
    'export default defineConfig({ lint: { rules: { ...shared } } });',
    'export default defineConfig({ lint: { ...base, rules: {} } });',
    'export default defineConfig({ ...base, lint: { rules: {} } });',
    "export default defineConfig({ lint: { rules: { 'no-console': level } } });",
    'export default defineConfig({ lint: { rules: makeRules() } });',
    'export default defineConfig({ lint });',
    'export default defineConfig({ lint: lintConfig });',
    'export default defineConfig(({ mode }) => ({ lint: { rules: {} } }));',
    'export default config;',
    "export default defineConfig({ lint: { rules: { [name]: 'error' } } });",
    'export default defineConfig({ lint: { rules: { `no-${x}`: 1 } } });',
  ];
  for (const text of code) {
    assert.deepEqual(readOxlintLiteral(`${text}\n`, 'vite-lint', 'vite.config.ts'), { kind: 'code' }, text);
  }
  // Other parts of the lint block may be code: only `rules` is read and edited.
  assert.deepEqual(readOxlintLiteral('export default defineConfig({ lint: { jsPlugins: plugins, rules: { eqeqeq: 1 } } });\n', 'vite-lint', 'vite.config.ts'), {
    kind: 'data',
    value: { rules: { eqeqeq: 1 } },
  });
});

test('change, insert and remove in a Vite+ config keep every other byte, the quotes and the trailing commas', () => {
  const changed = edited(VITE, 'vite-lint', 'vite.config.ts', ['lint'], [{ path: ['rules', 'no-debugger'], value: 'warn' }]);
  assert.equal(changed, VITE.replace("'no-debugger': 'error', // stop", "'no-debugger': 'warn', // stop"));
  const inserted = edited(VITE, 'vite-lint', 'vite.config.ts', ['lint'], [{ path: ['rules', 'no-console'], value: ['warn', { allow: ['error'] }] }]);
  assert.equal(
    inserted,
    VITE.replace("      eqeqeq: ['warn', 'smart'],\n", "      eqeqeq: ['warn', 'smart'],\n      'no-console': ['warn', { allow: ['error'] }],\n"),
  );
  const removed = edited(VITE, 'vite-lint', 'vite.config.ts', ['lint'], [{ path: ['rules', 'no-debugger'], remove: true }]);
  assert.equal(removed, VITE.replace("      'no-debugger': 'error', // stop the page\n", ''));
  const back = edited(inserted, 'vite-lint', 'vite.config.ts', ['lint'], [{ path: ['rules', 'no-console'], remove: true }]);
  assert.equal(back, VITE, 'insert then remove is the file as it was');
});

test('a config with no lint block gets one, in the file’s layout; double quotes are kept', () => {
  const plain = `import { defineConfig } from "vite-plus";

export default defineConfig({
  plugins: [],
});
`;
  const added = edited(
    plain,
    'vite-lint',
    'vite.config.ts',
    ['lint'],
    [
      { path: ['rules', 'no-debugger'], value: 'error' },
      { path: ['rules', 'no-alert'], value: 'warn' },
    ],
  );
  assert.equal(
    added,
    `import { defineConfig } from "vite-plus";

export default defineConfig({
  plugins: [],
  lint: {
    rules: {
      "no-debugger": "error",
      "no-alert": "warn",
    },
  },
});
`,
  );
  assert.deepEqual(readOxlintLiteral(added, 'vite-lint', 'vite.config.ts'), { kind: 'data', value: { rules: { 'no-debugger': 'error', 'no-alert': 'warn' } } });
  const noTrailing = 'export default {\n  plugins: []\n};\n';
  assert.equal(
    edited(noTrailing, 'vite-lint', 'vite.config.js', ['lint'], [{ path: ['rules', 'eqeqeq'], value: 'error' }]),
    "export default {\n  plugins: [],\n  lint: {\n    rules: {\n      eqeqeq: 'error'\n    }\n  }\n};\n",
  );
  assert.equal(
    edited('export default { lint: { rules: {} } };\n', 'vite-lint', 'vite.config.js', ['lint'], [{ path: ['rules', 'eqeqeq'], value: 'error' }]),
    "export default { lint: { rules: { eqeqeq: 'error' } } };\n",
  );
});

test('an edit whose path meets code is refused, never written', () => {
  const spread = "export default defineConfig({ lint: { rules: { ...base, 'no-alert': 'error' } } });\n";
  assert.deepEqual(editOxlintLiteral(spread, 'vite-lint', 'vite.config.ts', ['lint'], [{ path: ['rules', 'no-alert'], value: 'warn' }]), {
    ok: false,
    error: { code: 'not-literal', detail: 'vite.config.ts' },
  });
  const variable = 'export default defineConfig({ lint: { rules: shared } });\n';
  assert.equal(editOxlintLiteral(variable, 'vite-lint', 'vite.config.ts', ['lint'], [{ path: ['rules', 'eqeqeq'], value: 'warn' }]).ok, false);
  const functionConfig = 'export default defineConfig(() => ({}));\n';
  assert.equal(editOxlintLiteral(functionConfig, 'vite-lint', 'vite.config.ts', ['lint'], [{ path: ['rules', 'eqeqeq'], value: 'warn' }]).ok, false);
});

const OXLINTRC = `{
  // Oxlint reads comments and trailing commas.
  "$schema": "./node_modules/oxlint/configuration_schema.json",
  "plugins": ["unicorn", "typescript"],
  "rules": {
    "eslint/no-debugger": "error",
    "eqeqeq": ["warn", "smart"], /* strict */
    "no-console": 1,
  },
}
`;

test('.oxlintrc.json with comments and trailing commas reads as data and edits in place', () => {
  assert.deepEqual(readOxlintLiteral(OXLINTRC, 'jsonc', '.oxlintrc.json'), {
    kind: 'data',
    value: {
      $schema: './node_modules/oxlint/configuration_schema.json',
      plugins: ['unicorn', 'typescript'],
      rules: { 'eslint/no-debugger': 'error', eqeqeq: ['warn', 'smart'], 'no-console': 1 },
    },
  });
  const changed = edited(OXLINTRC, 'jsonc', '.oxlintrc.json', [], [{ path: ['rules', 'eslint/no-debugger'], value: 'off' }]);
  assert.equal(changed, OXLINTRC.replace('"eslint/no-debugger": "error"', '"eslint/no-debugger": "off"'));
  const inserted = edited(OXLINTRC, 'jsonc', '.oxlintrc.json', [], [{ path: ['rules', 'no-alert'], value: ['error'] }]);
  assert.equal(inserted, OXLINTRC.replace('    "no-console": 1,\n', '    "no-console": 1,\n    "no-alert": ["error"],\n'));
  const removed = edited(OXLINTRC, 'jsonc', '.oxlintrc.json', [], [{ path: ['rules', 'eqeqeq'], remove: true }]);
  assert.equal(removed, OXLINTRC.replace('    "eqeqeq": ["warn", "smart"], /* strict */\n', ''));
  const strict = '{\n  "rules": {\n    "no-debugger": "error",\n    "eqeqeq": "warn"\n  }\n}\n';
  assert.equal(
    edited(strict, 'jsonc', '.oxlintrc.json', [], [{ path: ['rules', 'eqeqeq'], remove: true }]),
    '{\n  "rules": {\n    "no-debugger": "error"\n  }\n}\n',
    'removing the last entry keeps the list without a trailing comma',
  );
  assert.equal(
    edited('{}\n', 'jsonc', '.oxlintrc.json', [], [{ path: ['rules', 'no-debugger'], value: 'error' }]),
    '{ "rules": { "no-debugger": "error" } }\n',
  );
  assert.deepEqual(readOxlintLiteral('{ "rules": { ', 'jsonc', '.oxlintrc.json'), { kind: 'code' }, 'a file that does not parse is left to Oxlint');
});

test('removing a key that is not there changes nothing; strings are escaped in the file’s quote', () => {
  assert.equal(edited(VITE, 'vite-lint', 'vite.config.ts', ['lint'], [{ path: ['rules', 'no-alert'], remove: true }]), VITE);
  const quoted = edited(
    VITE,
    'vite-lint',
    'vite.config.ts',
    ['lint'],
    [{ path: ['rules', 'no-restricted-globals'], value: ['error', { name: "it's", message: 'say "no"' }] }],
  );
  assert.match(quoted, /'no-restricted-globals': \['error', \{ name: 'it\\'s', message: 'say "no"' \}\],\n/);
  const read = readOxlintLiteral(quoted, 'vite-lint', 'vite.config.ts');
  assert.ok(read.kind === 'data');
  assert.deepEqual(read.value['rules'], {
    'no-debugger': 'error',
    eqeqeq: ['warn', 'smart'],
    'no-restricted-globals': ['error', { name: "it's", message: 'say "no"' }],
  });
});

test('removing a property followed by a long run of block comments and more code is fast and keeps the code', () => {
  // The hostile line from CodeQL alert 202 (js/redos): a property, then `/**/` thousands of times, then another property.
  // The regular expression this replaced backtracked exponentially on it (seconds at 26 comments); the scan is linear, so
  // the test finishing at all is the check, and the second property must survive the edit.
  const comments = '/**/'.repeat(20_000);
  const hostile = `{\n  "rules": {\n    "eqeqeq": "warn", ${comments} "no-alert": "error"\n  }\n}\n`;
  const removed = edited(hostile, 'jsonc', '.oxlintrc.json', [], [{ path: ['rules', 'eqeqeq'], remove: true }]);
  assert.equal(removed, `{\n  "rules": {\n ${comments} "no-alert": "error"\n  }\n}\n`);
  assert.deepEqual(readOxlintLiteral(removed, 'jsonc', '.oxlintrc.json'), { kind: 'data', value: { rules: { 'no-alert': 'error' } } });
  // Comments complete on the line, a line comment last, still go with the property; one left open does not.
  const tail = `{\n  "rules": {\n    "eqeqeq": "warn", ${comments} /* why */ // strict\n    "no-alert": "error"\n  }\n}\n`;
  assert.equal(
    edited(tail, 'jsonc', '.oxlintrc.json', [], [{ path: ['rules', 'eqeqeq'], remove: true }]),
    '{\n  "rules": {\n    "no-alert": "error"\n  }\n}\n',
  );
  const open = '{\n  "rules": {\n    "eqeqeq": "warn", /**/ /* runs on\n    */ "no-alert": "error"\n  }\n}\n';
  assert.equal(
    edited(open, 'jsonc', '.oxlintrc.json', [], [{ path: ['rules', 'eqeqeq'], remove: true }]),
    '{\n  "rules": {\n /**/ /* runs on\n    */ "no-alert": "error"\n  }\n}\n',
  );
});
