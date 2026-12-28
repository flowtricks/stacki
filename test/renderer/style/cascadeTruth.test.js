// Goal: the panel never crowns a rule that does not produce the value the page uses. Given the
// browser's own answer for a property, the resolved style is confirmed, corrected (another listed
// rule is crowned and every loser says why) or marked as an unlisted used value.
// Method: the owner's structure through the panel's real parser, matcher and resolver: three
// `h3 { margin-top }` rules in three stylesheets that a `global.css` imports in an order that
// differs from their alphabetical one. The ranking is run with the files listed alphabetically
// (the old order, where the 20px rule is crowned) and in import order; then the browser's answer
// is applied, including an answer no listed rule explains, and a value that matches only by text.
// A rule is also the browser's winner by its place: the only one listed and the only one on the page
// with that selector in that file. Each thing that makes the place ambiguous is a case. There is no
// browser here, so spellings are held in cascadeTruthChromium.test.js.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const esbuild = require('esbuild');
const { ROOT, repoPath } = require('../../helpers/sources.js');

const directory = repoPath('node_modules/.stacki-test');
fs.mkdirSync(directory, { recursive: true });
const bundle = path.join(directory, 'cascade-truth.bundle.js');
esbuild.buildSync({
  stdin: {
    contents: [
      "export { collectRules } from './src/features/style/model/css';",
      "export { parseRegion } from './src/features/style/model/cssRegions';",
      "export { computeRuleModel } from './src/features/style/model/cascade';",
      "export { resolveStyle } from './src/features/style/model/resolved';",
      "export { applyCascadeTruth, sameSelector } from './src/features/style/model/cascadeTruth';",
      "export { createDeclaredValues } from './src/features/style/model/declaredValue';",
      "export { orderByImports } from './src/features/style/model/cssImportOrder';",
    ].join('\n'),
    resolveDir: ROOT,
    loader: 'ts',
  },
  outfile: bundle,
  bundle: true,
  platform: 'node',
  format: 'cjs',
  logLevel: 'silent',
});
const model = require(bundle);
const values = model.createDeclaredValues();

const FILES = [
  { path: '/p/src/styles/base.css', code: 'h3 { margin-top: 0; }' },
  { path: '/p/src/styles/global.css', code: '@import "./live/webflow-shared.css";\n@import "./base.css";\n@import "./live/shared.css";' },
  { path: '/p/src/styles/live/shared.css', code: 'h3 { margin-top: 0; }' },
  { path: '/p/src/styles/live/webflow-shared.css', code: 'h3 { margin-top: 20px; }' },
];

async function resolved(files) {
  const order = { n: 0 };
  const rules = files.flatMap((file) => {
    const region = model.parseRegion({ start: 0, end: file.code.length, css: file.code, root: undefined });
    return model.collectRules(region, {
      embedKey: `file:${file.path}`,
      embedLabel: file.path,
      fromComponent: false,
      componentName: undefined,
      regionIndex: 0,
      idSeed: file.path,
      order,
    });
  });
  const domMatched = new Map([['h3', true]]);
  const ruleModel = await model.computeRuleModel(rules, { rootKey: 'root', view: undefined, domMatched });
  return model.resolveStyle(ruleModel, '', 'h3');
}

const origin = (selector, value, order) => ({ selector, value, important: false, conditions: [], order });

test('listed alphabetically the 20px rule is crowned, in import order the last 0 is', async () => {
  const alphabetical = [...FILES].sort((left, right) => left.path.localeCompare(right.path));
  const wrong = await resolved(alphabetical.filter((file) => !file.path.endsWith('global.css')));
  assert.equal(wrong.props.get('margin-top').winner.value, '20px');
  const placed = model.orderByImports(FILES);
  const ordered = placed.map((placement) => FILES.find((file) => file.path === placement.path));
  const right = await resolved(ordered.filter((file) => !file.path.endsWith('global.css')));
  assert.equal(right.props.get('margin-top').winner.value, '0');
  assert.match(right.props.get('margin-top').winner.embedKey, /live\/shared\.css$/);
});

test('the browser confirms the listed winner, and every loser says why it lost', async () => {
  const style = await resolved([FILES[3], FILES[0], FILES[2]]);
  const truth = new Map([
    ['margin-top', { used: '0px', winner: origin('h3', '0px', 3), candidates: [origin('h3', '20px', 1), origin('h3', '0px', 2), origin('h3', '0px', 3)] }],
  ]);
  const next = model.applyCascadeTruth(style, truth).props.get('margin-top');
  assert.equal(next.winner.value, '0');
  assert.equal(next.contributors.filter((contributor) => contributor.winning).length, 1);
  const losers = next.contributors.filter((contributor) => !contributor.winning);
  assert.deepEqual(
    losers.map((contributor) => [contributor.value, contributor.lossReason]),
    [
      ['0', 'order'],
      ['20px', 'order'],
    ],
  );
});

test('a wrongly crowned rule is corrected from the browser order', async () => {
  const wrongOrder = await resolved([FILES[0], FILES[2], FILES[3]]);
  assert.equal(wrongOrder.props.get('margin-top').winner.value, '20px');
  const truth = new Map([
    ['margin-top', { used: '0px', winner: origin('h3', '0px', 3), candidates: [origin('h3', '20px', 1), origin('h3', '0px', 2), origin('h3', '0px', 3)] }],
  ]);
  const next = model.applyCascadeTruth(wrongOrder, truth).props.get('margin-top');
  assert.equal(next.winner.value, '0');
  assert.equal(next.contributors.find((contributor) => contributor.winning).order, 3);
  assert.equal(next.contributors.filter((contributor) => contributor.value === '20px')[0].lossReason, 'order');
});

test('a used value no listed rule explains is shown as such, and no listed rule is crowned', async () => {
  const style = await resolved([FILES[3], FILES[0], FILES[2]]);
  const truth = new Map([['margin-top', { used: '13px', winner: origin('.script', '13px', 9), candidates: [origin('.script', '13px', 9)] }]]);
  const next = model.applyCascadeTruth(style, truth).props.get('margin-top');
  assert.equal(next.winner.origin, 'browser');
  assert.equal(next.winner.value, '13px');
  assert.equal(next.contributors.filter((contributor) => contributor.winning).length, 1);
  assert.ok(next.contributors.filter((contributor) => contributor.origin !== 'browser').every((contributor) => contributor.lossReason === 'other'));
});

test('a property the page did not answer for keeps the panel reading, and equal text counts as confirmed', async () => {
  const style = await resolved([FILES[3], FILES[0], FILES[2]]);
  assert.equal(model.applyCascadeTruth(style, new Map()), style);
  const same = new Map([['margin-top', { used: '0px', winner: origin('some, other, list', '0px', 2), candidates: [] }]]);
  assert.equal(model.applyCascadeTruth(style, same).props.get('margin-top').winner.origin, 'embed');
});

test('declared values and selectors compare the way the browser spells them', () => {
  assert.ok(values.same('margin', '0', '0px'));
  assert.ok(values.same('margin', '0 auto', '0px auto'));
  assert.ok(values.same('margin', 'VAR(--a)', 'var(--a)'));
  assert.ok(!values.same('margin', '1px', '2px'));
  assert.ok(model.sameSelector('h3', 'h1, h2, h3'));
  assert.ok(model.sameSelector('a[href=x]', 'a[href="x"]'));
  assert.ok(!model.sameSelector('h3', 'h4'));
});

test('a value of a custom property is kept as written, so only its own text is the same', () => {
  assert.ok(values.same('--x', ' #FFF ', '#FFF'));
  assert.ok(!values.same('--x', '#FFF', '#fff'));
});

// One listed `h3 { margin-top: $gap }` in shared.css, selected, against a page rule that says `4px`.
async function placed({ winner, others = [], listed = [{ path: '/p/src/styles/live/shared.css', code: 'h3 { margin-top: $gap; }' }] }) {
  const style = await resolved(listed);
  const own = { ...origin('h3', '4px', 5), file: '/p/src/styles/live/shared.css', ...winner };
  return model.applyCascadeTruth(style, new Map([['margin-top', { used: '4px', winner: own, candidates: [...others, own] }]])).props.get('margin-top');
}

test('the only rule with the selector in the file is the winner, whatever its value says', async () => {
  for (const file of [
    '/p/src/styles/live/shared.css',
    '/src/styles/live/shared.css',
    '/p/src/styles/live/shared.css?direct',
    '/p/src/styles/live/shared%2Ecss',
  ]) {
    const next = await placed({ winner: { file } });
    assert.equal(next.overridden, false, file);
    assert.equal(next.winner.value, '$gap', file);
  }
});

test('a place that could be another rule proves nothing, and the label stays overridden', async () => {
  const twin = { ...origin('h3', '9px', 2), file: '/p/src/styles/live/shared.css' };
  const cases = {
    'another file': { winner: { file: '/p/node_modules/kit/shared.css' } },
    'no file': { winner: { file: undefined } },
    'another selector': { winner: { selector: 'body h3' } },
    'a condition': { winner: { conditions: ['@media (min-width: 1px)'] } },
    'another importance': { winner: { important: true } },
    'a script': { winner: { selector: 'style', file: undefined } },
    'two page rules': { winner: {}, others: [twin] },
  };
  for (const [name, input] of Object.entries(cases)) {
    const next = await placed(input);
    assert.equal(next.overridden, true, name);
    assert.equal(next.winner.origin, 'browser', name);
  }
});

test('a page rule of the same selector inside a condition does not make the place ambiguous', async () => {
  const conditional = { ...origin('h3', '9px', 2), file: '/p/src/styles/live/shared.css', conditions: ['@media print'] };
  assert.equal((await placed({ winner: {}, others: [conditional] })).overridden, false);
});

test('a scoped or nested selector is the one the file writes', () => {
  assert.ok(model.sameSelector('.a .b', '.a[data-astro-cid-x1] .b[data-astro-cid-x1]'));
  assert.ok(model.sameSelector('.a', '.a:where(.astro-x1)'));
  assert.ok(!model.sameSelector('.a', '.a[data-state]'));
});
