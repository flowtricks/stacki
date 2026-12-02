// Goal: the "Add a font" draft turns into exactly the setup request the person was shown, with the approved
// defaults (a variable file covers its whole range; a WOFF2 copy of a face wins over a TTF; the family comes
// from the files), and refuses what cannot be set up; the style panel's font picker offers the site's own fonts
// as the variable that loads them and no longer offers a hard-coded Google list that only wrote a name; and the
// Fonts screen's access follows Fonts, Code and Assets. Method: bundle the real modules with esbuild and call
// them over hand-made states and checked files. The card's plain words (weights as names, roles as uses) and
// the replace and add-files modes of the same window are checked the same way.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const esbuild = require('esbuild');
const { repoPath } = require('../../helpers/sources.js');

const output = repoPath('node_modules/.stacki-test/add-font-model.cjs');
fs.mkdirSync(path.dirname(output), { recursive: true });
esbuild.buildSync({
  stdin: {
    contents: [
      "export * from './src/features/fonts/addFontModel';",
      "export { fontsAccessOf } from './src/lib/fontsHost';",
      "export { weightsLine, usageLine, weightText, usesOfWeight } from './src/features/fonts/fontWords';",
      "export { fontOptions, quoteFamily, primaryFamily } from './src/features/style/FontFields';",
    ].join('\n'),
    resolveDir: repoPath('package.json').replace(/package\.json$/, ''),
    loader: 'tsx',
  },
  outfile: output,
  bundle: true,
  platform: 'node',
  format: 'cjs',
  logLevel: 'silent',
  // The picker's module draws React; only its pure helpers are called here.
  external: ['react', 'react-dom', 'postcss', '@codemirror/*', '@lezer/*'],
});
const model = require(output);

const DIGEST = (letter) => letter.repeat(64);
const STATE = {
  revision: DIGEST('f'),
  support: { kind: 'supported', version: '7.4.13' },
  config: { kind: 'plain', file: 'astro.config.mjs' },
  families: [{ kind: 'family', name: 'Inter', cssVariable: '--font-inter', provider: 'local', faces: [], uses: [], roles: [] }],
  other: [],
  heads: [{ file: 'src/components/BaseHead.astro', pages: 3, hasFontTag: true }],
  problems: [],
  folder: 'src/assets/fonts',
  block: undefined,
  roles: [],
  weightUses: [],
  italicUses: 0,
  unfinished: undefined,
};

function file(token, overrides) {
  return {
    kind: 'ready',
    token: DIGEST(token),
    name: `${token}.woff2`,
    format: 'woff2',
    bytes: 1000,
    family: 'Clash Display',
    weight: 400,
    style: 'normal',
    axes: [],
    license: undefined,
    existing: undefined,
    ...overrides,
  };
}

test('files become faces: the family from the files, a variable range, and WOFF2 preferred for one face', () => {
  let draft = model.initialDraft(STATE, { cssVariable: undefined, tag: 'add' });
  assert.equal(draft.head, 'src/components/BaseHead.astro', 'the first head is chosen');
  draft = model.withFiles(draft, [
    file('a'),
    file('b', { format: 'ttf', name: 'b.ttf' }),
    file('c', { axes: [{ tag: 'wght', min: 100, max: 900 }], style: 'italic' }),
    { kind: 'refused', name: 'x.woff2', reason: 'damaged' },
  ]);
  assert.equal(draft.family, 'Clash Display');
  assert.deepEqual(
    draft.faces.map((face) => [face.name, face.weight, face.style, face.skipped]),
    [
      ['a.woff2', '400', 'normal', false],
      ['b.ttf', '400', 'normal', true],
      ['c.woff2', '100 900', 'italic', false],
    ],
  );
  assert.equal(model.variableOf(draft), '--font-clash-display');
  const request = model.requestOf(draft, STATE);
  assert.deepEqual(request, {
    revision: DIGEST('f'),
    family: 'Clash Display',
    cssVariable: '--font-clash-display',
    fallback: 'sans-serif',
    preload: false,
    head: 'src/components/BaseHead.astro',
    source: {
      kind: 'upload',
      faces: [
        { token: DIGEST('a'), weight: '400', style: 'normal' },
        { token: DIGEST('c'), weight: '100 900', style: 'italic' },
      ],
    },
  });
  // Removing the WOFF2 brings the TTF back.
  const without = model.withoutFace(draft, DIGEST('a'));
  assert.equal(without.faces.find((face) => face.name === 'b.ttf').skipped, false);
  assert.deepEqual(model.weightChoices({ range: '100 900' }).slice(0, 2), ['100 900', '100']);
});

test('what cannot be set up is named, first problem first', () => {
  const empty = model.initialDraft(STATE, { cssVariable: undefined, tag: 'add' });
  assert.equal(model.draftProblem(empty, STATE), 'family');
  assert.equal(model.draftProblem({ ...empty, family: 'Inter' }, STATE), 'variable-taken');
  assert.equal(model.draftProblem({ ...empty, family: 'Brand', cssVariable: 'brand' }, STATE), 'variable');
  assert.equal(model.draftProblem({ ...empty, family: 'Brand' }, STATE), 'no-files');
  const twice = model.withFiles({ ...empty, family: 'Brand' }, [file('a'), file('d')]);
  assert.equal(model.draftProblem(twice, STATE), 'same-face');
  assert.equal(model.requestOf(twice, STATE), undefined);
  const online = { ...empty, source: 'online', family: 'Roboto', weights: [] };
  assert.equal(model.draftProblem(online, STATE), 'no-weights');
  assert.deepEqual(model.requestOf({ ...online, weights: [700, 400] }, STATE).source, {
    kind: 'online',
    provider: 'google',
    weights: [400, 700],
    italic: false,
    subsets: ['latin'],
  });
  // A fix for FontFamilyNotFound starts with the variable the page asks for, and adds no second tag.
  const fix = model.initialDraft(STATE, { cssVariable: '--font-clash', tag: 'exists' });
  assert.equal(model.variableOf({ ...fix, family: 'Anything' }), '--font-clash');
  assert.equal(fix.head, undefined);
});

test('the picker offers the site fonts as their variable, then system fonts, and no Google list', () => {
  const translate = (key) => key;
  const { options, byPrimary } = model.fontOptions(
    { fonts: ['Inter', 'Comic Neue', 'Arial'], site: [{ name: 'Inter', cssVariable: '--font-inter' }], addFont: true },
    translate,
  );
  const values = options.map((option) => option.value);
  assert.deepEqual(values.slice(0, 5), ['', '__head_site', 'var(--font-inter)', 'Comic Neue', '__head_system']);
  assert.ok(!values.includes('Montserrat'), 'the hard-coded Google list is gone');
  assert.ok(values.includes('Arial'));
  assert.ok(values.includes('__add_font'));
  assert.equal(byPrimary.get(model.primaryFamily('var(--font-inter), sans-serif')), 'var(--font-inter)', 'a written variable is recognised');
  assert.equal(model.quoteFamily('var(--font-inter)'), 'var(--font-inter)', 'a variable is written as it is');
  assert.equal(model.quoteFamily('Comic Neue'), '"Comic Neue"');
  const withoutHost = model.fontOptions({ fonts: [], site: [], addFont: false }, translate);
  assert.ok(!withoutHost.options.some((option) => option.value === '__add_font' || option.value === '__head_site'));
});

test('changing fonts needs Code and Assets as well as Fonts; otherwise the screen only looks, and says why', () => {
  assert.deepEqual(model.fontsAccessOf({ code: true, assets: true }), { kind: 'change' });
  assert.deepEqual(model.fontsAccessOf({ code: false, assets: true }), { kind: 'look', missing: 'code' });
  assert.deepEqual(model.fontsAccessOf({ code: true, assets: false }), { kind: 'look', missing: 'assets' });
  assert.deepEqual(model.fontsAccessOf({ code: false, assets: false }), { kind: 'look', missing: 'both' });
});

const translate = (key, values = {}) =>
  ({
    'fonts.weight.thin': 'Thin',
    'fonts.weight.regular': 'Regular',
    'fonts.weight.semibold': 'Semibold',
    'fonts.weight.bold': 'Bold',
    'fonts.weight.black': 'Black',
    'fonts.weight.range': `${values.from} to ${values.to}`,
    'fonts.card.italic': 'Italic',
    'fonts.card.usedFor': `Used for ${values.purposes}`,
    'fonts.card.usedIn': `Used in ${values.count} places`,
    'fonts.card.noUses': 'No uses found',
    'fonts.purpose.heading': 'headings',
    'fonts.purpose.body': 'body text',
  })[key] ?? key;
const list = (values) => values.join(', ');
const ONLINE = {
  kind: 'family',
  name: 'Fraunces',
  cssVariable: '--font-fraunces',
  provider: 'google',
  weights: ['600', '400'],
  styles: ['normal', 'italic'],
  faces: [],
  uses: [{ kind: 'css', file: 'a.css', line: 1 }],
  roles: [],
};

test('a card says weights as names and roles as uses, never variable names', () => {
  assert.equal(model.weightsLine(translate, ONLINE, list), 'Regular, Semibold · Italic');
  assert.equal(
    model.weightsLine(translate, { ...ONLINE, weights: undefined, styles: ['normal'] }, list),
    'Regular',
    'Astro loads Regular when no weight is written',
  );
  assert.equal(model.weightText(translate, '100 900'), 'Thin to Black');
  const roles = [
    { variable: '--h1-font-family', purpose: 'heading', file: 'a.css', line: 1, target: '--font-fraunces', editable: true },
    { variable: '--primary-family', purpose: 'body', file: 'a.css', line: 2, target: '--font-fraunces', editable: true },
  ];
  assert.equal(model.usageLine(translate, { ...STATE, roles }, ONLINE, list), 'Used for headings, body text');
  assert.equal(model.usageLine(translate, STATE, ONLINE, list), 'Used in 1 places');
  assert.equal(model.usageLine(translate, STATE, { ...ONLINE, uses: [] }, list), 'No uses found');
  assert.equal(model.usesOfWeight({ ...STATE, weightUses: [{ weight: 700, uses: 12 }] }, 700), 12);
});

test('replace keeps the font’s variable, and adding files asks only for files', () => {
  const replace = { kind: 'replace', cssVariable: '--font-inter', family: 'Inter' };
  const draft = model.initialDraft(STATE, { mode: replace, cssVariable: undefined, tag: 'exists', search: undefined });
  assert.equal(draft.cssVariable, '--font-inter');
  assert.equal(model.draftProblem({ ...draft, family: 'Geist', source: 'online' }, STATE, replace), undefined, 'the variable is the font’s own, not taken');
  const request = model.changeRequestOf({ ...draft, family: 'Geist', source: 'online', provider: 'fontsource' }, STATE, replace);
  assert.equal(request.kind, 'replace');
  assert.equal(request.cssVariable, '--font-inter');
  assert.equal(request.source.kind, 'online');
  const faces = { kind: 'faces', cssVariable: '--font-inter', family: 'Inter' };
  const adding = model.withFiles(model.initialDraft(STATE, { mode: faces, cssVariable: undefined, tag: 'exists', search: undefined }), [
    file('b', { weight: 700 }),
  ]);
  const added = model.changeRequestOf(adding, STATE, faces);
  assert.deepEqual(added, {
    kind: 'faces',
    revision: STATE.revision,
    cssVariable: '--font-inter',
    add: [{ token: DIGEST('b'), weight: '700', style: 'normal' }],
    remove: [],
    deleteFiles: false,
  });
  const search = model.initialDraft(STATE, { mode: { kind: 'add' }, cssVariable: undefined, tag: 'add', search: 'Comic Neue' });
  assert.equal(search.source, 'online');
  assert.equal(search.family, 'Comic Neue');
});
