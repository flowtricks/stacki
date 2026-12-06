// Goal: what the project's own tools print is read at the boundary and nothing else is trusted (docs/lint-audits.md,
// "Running the tools"): each report becomes normalized findings with derived category and icon, files made
// project-relative, every invalid shape refused as `output-invalid` (never a crash), and no cap on the number of
// findings (AGENTS.md rule 11).
// Methodology: canned outputs in test/fixtures/lintAudits/outputs. CAPTURED from the real tool: eslint-report.json
// (`eslint --format json-with-metadata`, ESLint 10.16.0, the eslint-flat fixture), eslint-print-config.json
// (`eslint --print-config`) and eslint-describe.json (Stacki's describe script against ESLint 10.16.0's API). HAND-WRITTEN
// from each tool's documented types (Stylelint 18's `LintResult`/`Warning`, Lighthouse CI 0.16's assertion results and
// a Lighthouse 13 report): stylelint-report.json, stylelint-print-config.json, lighthouse-assertion-results.json,
// lighthouse-lhr.json. `<root>` in a canned report stands for the project folder.
import assert from 'node:assert/strict';
import test from 'node:test';
import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  lighthouseNodeOf,
  parseEslintPrintConfig,
  parseEslintReport,
  parseEslintRuleDescriptions,
  parseLighthouseAssertions,
  parseLighthouseAssertionsConfig,
  parseLighthouseReport,
  parseStylelintPrintConfig,
  parseStylelintReport,
  projectRelativeFile,
} from '#dist/shared/properties/lintAudits/lintToolOutput.js';

const OUTPUTS = path.join(process.cwd(), 'test/fixtures/lintAudits/outputs');
const ROOT = '/Users/someone/site';
// Null as a tool's JSON report writes it; our own values never hold it.
const jsonNull: unknown = JSON.parse('null');

function canned(name: string): unknown {
  const text = fs.readFileSync(path.join(OUTPUTS, name), 'utf8').split('<root>').join(ROOT);
  const parsed: unknown = JSON.parse(text);
  return parsed;
}

test('ESLint json-with-metadata: findings with places, severities, fixes, and the rule words from rulesMeta', () => {
  const report = parseEslintReport(canned('eslint-report.json'), [ROOT]);
  assert.ok(report.ok);
  assert.equal(report.value.fileCount, 1);
  assert.deepEqual(
    report.value.findings.map((finding) => [finding.ruleId, finding.severity, finding.file, finding.line, finding.column, finding.category, finding.icon]),
    [
      ['no-unused-vars', 'error', 'src/app.js', 1, 7, 'code', 'braces'],
      ['eqeqeq', 'error', 'src/app.js', 2, 17, 'code', 'braces'],
      ['no-console', 'warning', 'src/app.js', 3, 3, 'code', 'braces'],
    ],
  );
  assert.equal(report.value.findings[1]?.docsUrl, 'https://eslint.org/docs/latest/rules/eqeqeq');
  // A suggestion is not a fix ESLint applies with --fix.
  assert.equal(report.value.findings[0]?.fixable, false);
  assert.equal(report.value.rulesMeta.get('no-unused-vars')?.description, 'Disallow unused variables');
});

test('ESLint: a parse failure has no rule id and is named parse-error; a file outside the project keeps no path', () => {
  const report = parseEslintReport(
    {
      results: [
        {
          filePath: '/elsewhere/a.js',
          messages: [{ ruleId: jsonNull, fatal: true, severity: 2, message: 'Parsing error: Unexpected token', line: 1, column: 1 }],
        },
      ],
      metadata: { rulesMeta: {} },
    },
    [ROOT],
  );
  assert.ok(report.ok);
  assert.equal(report.value.findings[0]?.ruleId, 'parse-error');
  assert.equal(report.value.findings[0]?.file, undefined);
});

test('ESLint: every invalid shape is output-invalid, never a throw', () => {
  const bad: unknown[] = [
    undefined,
    'text',
    [],
    { results: 'x' },
    { results: [{ filePath: 3, messages: [] }] },
    { results: [{ filePath: '/a', messages: 'x' }] },
    { results: [{ filePath: '/a', messages: [{ ruleId: 'x', severity: 0, message: 'm' }] }] },
    { results: [{ filePath: '/a', messages: [{ ruleId: 'x', severity: 3, message: 'm' }] }] },
    { results: [{ filePath: '/a', messages: [{ ruleId: 'x', severity: 2, message: 4 }] }] },
    { results: [{ filePath: '/a', messages: [{ ruleId: 'x', severity: 2, message: 'm', line: -1 }] }] },
    { results: [{ filePath: '/a', messages: [{ ruleId: 'x', severity: 2, message: 'm', line: 1.5 }] }] },
  ];
  for (const input of bad) {
    const report = parseEslintReport(input, [ROOT]);
    assert.equal(report.ok, false, JSON.stringify(input));
    assert.equal(report.ok ? '' : report.error.code, 'output-invalid');
  }
});

test('a huge report is read in full: no cap on findings', () => {
  const count = 60_000;
  const messages = Array.from({ length: count }, (_, index) => ({
    ruleId: 'no-console',
    severity: 1,
    message: 'Unexpected console statement.',
    line: index + 1,
    column: 1,
  }));
  const report = parseEslintReport({ results: [{ filePath: `${ROOT}/big.js`, messages }], metadata: { rulesMeta: {} } }, [ROOT]);
  assert.ok(report.ok);
  assert.equal(report.value.findings.length, count);
  assert.equal(report.value.findings.at(-1)?.line, count);
});

test('ESLint --print-config: severities in every spelling, options kept as data', () => {
  const config = parseEslintPrintConfig(canned('eslint-print-config.json'));
  assert.ok(config.ok);
  assert.deepEqual(config.value.rules.get('no-console'), { severity: 'warning', options: [{}] });
  assert.deepEqual(config.value.rules.get('eqeqeq'), { severity: 'error', options: ['always'] });
  const spelled = parseEslintPrintConfig({ rules: { a: 'off', b: 'warn', c: ['error', { x: 1 }], d: 0 } });
  assert.ok(spelled.ok);
  assert.deepEqual(
    [...spelled.value.rules.values()].map((rule) => rule.severity),
    ['off', 'warning', 'error', 'off'],
  );
  assert.equal(parseEslintPrintConfig({ rules: { a: 'loud' } }).ok, false);
  assert.equal(parseEslintPrintConfig([1]).ok, false);
});

test('ESLint rule descriptions from its API, links only http(s)', () => {
  const described = parseEslintRuleDescriptions(canned('eslint-describe.json'));
  assert.ok(described.ok);
  assert.equal(described.value.get('eqeqeq')?.description, 'Require the use of `===` and `!==`');
  assert.equal(described.value.get('eqeqeq')?.fixable, true);
  const unsafe = parseEslintRuleDescriptions({ x: { description: 'd', url: 'javascript:alert(1)' } });
  assert.ok(unsafe.ok);
  assert.equal(unsafe.value.get('x')?.docsUrl, undefined);
  assert.equal(parseEslintRuleDescriptions('x').ok, false);
});

test('Stylelint json: messages without the rule suffix, severities, fixes, invalid options as one finding', () => {
  const report = parseStylelintReport(canned('stylelint-report.json'), [ROOT]);
  assert.ok(report.ok);
  assert.equal(report.value.fileCount, 2);
  const [hex, duplicate, invalid] = report.value.findings;
  assert.deepEqual(
    [hex?.ruleId, hex?.message, hex?.severity, hex?.file, hex?.icon, hex?.category],
    ['color-no-hex', 'Unexpected hex color "#f00"', 'warning', 'src/styles/global.css', 'droplet', 'css'],
  );
  assert.equal(duplicate?.fixable, true);
  assert.equal(duplicate?.severity, 'error');
  assert.equal(invalid?.ruleId, 'invalid-option');
  assert.equal(invalid?.line, undefined);
  assert.equal(report.value.rulesMeta.get('color-no-hex')?.docsUrl, 'https://stylelint.io/user-guide/rules/color-no-hex');
  for (const bad of [{}, [{ warnings: 'x' }], [{ warnings: [{ rule: 'a', severity: 'loud', text: 't', line: 1, column: 1 }] }], [3]]) {
    assert.equal(parseStylelintReport(bad, [ROOT]).ok, false, JSON.stringify(bad));
  }
});

test('Stylelint --print-config: null is off, the secondary severity wins, else defaultSeverity', () => {
  const config = parseStylelintPrintConfig(canned('stylelint-print-config.json'));
  assert.ok(config.ok);
  assert.equal(config.value.defaultSeverity, 'warning');
  assert.equal(config.value.rules.get('color-named')?.severity, 'off');
  assert.equal(config.value.rules.get('declaration-block-no-duplicate-properties')?.severity, 'error');
  assert.equal(config.value.rules.get('selector-max-id')?.severity, 'warning');
  assert.deepEqual(config.value.rules.get('selector-max-id')?.options, [0]);
});

test('Lighthouse report: titles, descriptions, categories and weights from the tool', () => {
  const meta = parseLighthouseReport(canned('lighthouse-lhr.json'));
  assert.ok(meta.ok);
  assert.deepEqual(meta.value.get('largest-contentful-paint'), {
    title: 'Largest Contentful Paint',
    description: 'Largest Contentful Paint marks the time at which the largest text or image is painted.',
    category: 'performance',
    weight: 25,
  });
  // The first category that lists an audit wins.
  assert.equal(meta.value.get('document-title')?.category, 'accessibility');
  assert.equal(meta.value.get('categories:seo')?.title, 'SEO');
  assert.deepEqual(lighthouseNodeOf(canned('lighthouse-lhr.json'), 'color-contrast'), { selector: 'main > p.lede', snippet: '<p class="lede">' });
  assert.deepEqual(lighthouseNodeOf(undefined, 'x'), {});
  assert.equal(parseLighthouseReport({ audits: 'x' }).ok, false);
});

test('Lighthouse CI assertions: failed ones become findings, with what was measured and the failing element', () => {
  const meta = parseLighthouseReport(canned('lighthouse-lhr.json'));
  assert.ok(meta.ok);
  const report = parseLighthouseAssertions(canned('lighthouse-assertion-results.json'), meta.value, (auditId) =>
    lighthouseNodeOf(canned('lighthouse-lhr.json'), auditId),
  );
  assert.ok(report.ok);
  assert.equal(report.value.fileCount, 1);
  assert.deepEqual(
    report.value.findings.map((finding) => [finding.ruleId, finding.severity, finding.category, finding.icon]),
    [
      ['largest-contentful-paint', 'warning', 'performance', 'gauge'],
      ['categories:accessibility', 'error', 'accessibility', 'accessibility'],
      ['color-contrast', 'error', 'accessibility', 'contrast'],
    ],
  );
  const [lcp, , contrast] = report.value.findings;
  assert.equal(lcp?.measured, 'expected <= 2500, found 3120.5');
  assert.equal(lcp?.page, 'http://localhost:4321/');
  assert.equal(contrast?.selector, 'main > p.lede');
  assert.equal(contrast?.file, undefined);
  for (const bad of [
    {},
    [{ passed: false, level: 'loud', auditId: 'x' }],
    [{ passed: false, level: 'off', auditId: 'x' }],
    [{ passed: false, level: 'warn' }],
  ]) {
    assert.equal(parseLighthouseAssertions(bad, new Map(), () => ({})).ok, false, JSON.stringify(bad));
  }
});

test('Lighthouse CI config as data: assertions and their levels, a preset named', () => {
  const config = parseLighthouseAssertionsConfig({
    ci: { assert: { preset: 'lighthouse:recommended', assertions: { 'categories:seo': ['error', { minScore: 0.9 }], 'uses-rel-preload': 'off' } } },
  });
  assert.ok(config.ok);
  assert.equal(config.value.preset, 'lighthouse:recommended');
  assert.deepEqual(config.value.rules.get('categories:seo'), { severity: 'error', options: [{ minScore: 0.9 }] });
  assert.equal(config.value.rules.get('uses-rel-preload')?.severity, 'off');
  assert.equal(parseLighthouseAssertionsConfig({ ci: { assert: { assertions: { a: ['loud'] } } } }).ok, false);
  const empty = parseLighthouseAssertionsConfig(undefined);
  assert.ok(empty.ok);
  assert.equal(empty.value.rules.size, 0);
});

test('project-relative files: either spelling of the root, Windows separators, nothing outside', () => {
  assert.equal(projectRelativeFile('/private/var/site/src/a.css', ['/var/site', '/private/var/site']), 'src/a.css');
  assert.equal(projectRelativeFile('C:\\site\\src\\a.css', ['C:\\site']), 'src/a.css');
  assert.equal(projectRelativeFile('/site-other/a.css', ['/site']), undefined);
  assert.equal(projectRelativeFile('/site/../etc/passwd', ['/site']), undefined);
});
