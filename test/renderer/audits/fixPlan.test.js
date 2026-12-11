// Goal: the "N fixes ready" planner describes exactly the fixes Apply makes: one description per fixable finding, in
// the same order, each with its audit, file, element and a one-line change (only the markup tokens that differ), with
// no most; the view's plan holds the very findings its `fixable` list holds, so the count, the list and Apply cannot
// diverge.
// Method: bundle the real planner and view with esbuild and call them on findings written here, valid ones and the
// edge cases: no fixes, twenty thousand, a fix that adds an attribute, one that renames, a long value, an ignored
// finding, and a finding without a fix (which the planner refuses, as a programmer error).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const esbuild = require('esbuild');
const { repoPath } = require('../../helpers/sources.js');

const output = repoPath('node_modules/.stacki-test/fix-plan.cjs');
fs.mkdirSync(path.dirname(output), { recursive: true });
esbuild.buildSync({
  stdin: {
    contents: [
      "export { planFixes, describeFix, changeLine, differing, CHANGE_CHARS_MAX } from './src/features/audits/fixPlan';",
      "export { auditView } from './src/features/audits/auditView';",
    ].join('\n'),
    resolveDir: repoPath('.'),
    loader: 'ts',
  },
  outfile: output,
  bundle: true,
  platform: 'node',
  format: 'cjs',
  logLevel: 'silent',
});
const { planFixes, describeFix, changeLine, differing, CHANGE_CHARS_MAX, auditView } = require(output);

let counter = 0;
function finding(check, extra) {
  counter += 1;
  return {
    id: `${check}:${counter}`,
    check,
    file: 'src/pages/index.astro',
    fileKind: 'page',
    element: { path: [0, counter], tag: 'img', line: counter },
    detail: '',
    source: 'static',
    fix: undefined,
    ...extra,
  };
}
const fixOf = (before, after, label = 'Set alt=""') => ({ label, before, after, file: 'src/pages/index.astro', edits: [] });
const fixable = (count) =>
  Array.from({ length: count }, (_, index) =>
    finding('img-decorative', {
      fix: fixOf(`<img src="/a${index}.png" alt="Swirl" role="presentation">`, `<img src="/a${index}.png" alt="" role="presentation">`),
    }),
  );

test('no fixes make an empty plan', () => {
  assert.equal(planFixes([]).findings.length, 0);
});

test('every fix is planned and described, however many there are', () => {
  const findings = fixable(20_000);
  const plan = planFixes(findings);
  assert.equal(plan.findings, findings);
  assert.equal(describeFix(plan.findings.at(-1)).id, findings.at(-1).id);
});

test('a description names the audit, the file, the element and the label', () => {
  const only = describeFix(planFixes(fixable(1)).findings[0]);
  assert.equal(only.check, 'img-decorative');
  assert.equal(only.file, 'src/pages/index.astro');
  assert.equal(only.element.tag, 'img');
  assert.equal(only.label, 'Set alt=""');
});

test('markup changes show only the tokens that differ', () => {
  assert.deepEqual(differing('<h1 id="hero">', '<h1 id="hero-2">'), { before: 'hero', after: 'hero-2' });
  assert.deepEqual(differing('<img src="/a.png">', '<img src="/a.png" alt="">'), { before: '', after: 'alt=""' });
  assert.deepEqual(differing('<html>', '<html lang="en">'), { before: '', after: 'lang="en"' });
});

test('a fix’s change line is the markup that differs', () => {
  assert.deepEqual(changeLine(fixOf('<img alt="Swirl">', '<img alt="">')), { before: 'Swirl', after: '' });
});

test('a long change is clipped to the limit with an ellipsis', () => {
  const long = 'x'.repeat(CHANGE_CHARS_MAX * 2);
  const change = differing(`<p>${long}</p>`, `<p>${long}y</p>`);
  assert.ok(change.after.length <= CHANGE_CHARS_MAX);
  assert.ok(change.after.endsWith('…'));
});

test('a finding without a fix is a programmer error', () => {
  assert.throws(() => planFixes([finding('img-decorative', {})]), /every planned finding has a fix/);
});

test('the view plans exactly its fixable findings and skips ignored ones', () => {
  const findings = fixable(3);
  const view = auditView({ findings, ignored: new Set([findings[1].id]), filter: 'all', search: '', showIgnored: false });
  assert.equal(view.fixable.length, 2);
  assert.equal(view.fixPlan.findings, view.fixable);
  assert.deepEqual(
    view.fixPlan.findings.map((item) => item.id),
    [findings[0].id, findings[2].id],
  );
});
