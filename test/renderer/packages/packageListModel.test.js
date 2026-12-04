// Goal: the Packages list's pure rules hold, including at their edges. Descriptions lose Markdown and HTML and are
// capped with an ellipsis (never a marketing paragraph); a row gets a mark only for something to look at, and every
// row stays in the section of its purpose (Astro and integrations, Design and UI, Fonts, Tools, Other last) whatever
// the checks find; sections come in a fixed order, empty ones are left out, a search narrows by name and words, and short sections start open while long
// ones start closed; stored open states are parsed key by key; the add suggestions are bounded and grouped; the
// arrow keys move within bounds. Method: the real modules bundled as the app bundles them, fed hand-built rows
// (valid, invalid, and valid becoming invalid), and their results read back.
const test = require('node:test');
const assert = require('node:assert/strict');
const loadRenderer = require('../../helpers/rendererModule.js');

const { plainDescription, DESCRIPTION_LIMITS } = loadRenderer('src/features/packages/plainDescription.ts');
const { rowMarks, needsAttention } = loadRenderer('src/features/packages/packageMarks.ts');
const sections = loadRenderer('src/features/packages/packageSections.ts');
const { parseSectionChoices } = loadRenderer('src/features/packages/sectionMemory.ts');
const suggestions = loadRenderer('src/features/packages/addSuggestions.ts');
const { measureSpeedFactor } = loadRenderer('test/helpers/scaleFixtures.ts');

const row = (name, fields = {}) => ({
  name,
  section: 'dependencies',
  wanted: '^1.0.0',
  installed: '1.0.0',
  source: 'registry',
  group: 'site',
  glossary: undefined,
  description: undefined,
  uses: ['code'],
  useFiles: [],
  useFilesMore: 0,
  parts: [],
  warnings: [],
  latest: { kind: 'not-checked' },
  integration: false,
  ...fields,
});
const advisory = (name, severity) => ({ id: 1, package: name, version: '1.0.0', title: 'x', severity, range: '<2', direct: true, fixKnown: true });

const GSAP =
  "GSAP is a **framework-agnostic** JavaScript animation library that turns developers into animation superheroes. Build high-performance animations that work in **every** major browser. Animate CSS, SVG, canvas, React, Vue, WebGL, colors, strings, motion paths, generic objects...anything JavaScript can touch! The ScrollTrigger plugin lets you create jaw-dropping scroll-based animations with minimal code. No other library delivers such advanced sequencing, reliability, and tight control while solving real-world problems on over 12 million sites. GSAP works around countless browser inconsistencies; your animations **just work**. At its core, GSAP is a high-speed property manipulator, updating values over time with extreme accuracy. It's up to 20x faster than jQuery! See https://gsap.com/why-gsap/";

test('descriptions: Markdown and HTML are stripped, long text is capped at a word with an ellipsis', () => {
  assert.equal(plainDescription('A **bold** and _soft_ [link](https://x.y) with `code` <b>here</b>'), 'A bold and soft link with code here');
  assert.equal(plainDescription('![badge](https://img) Real words'), 'Real words');
  assert.equal(plainDescription('# Heading\nline'), 'Heading line');
  assert.equal(plainDescription('keeps snake_case_names and 2*3*4'), 'keeps snake_case_names and 2*3*4');
  const long = plainDescription(GSAP);
  assert.ok(long.length <= DESCRIPTION_LIMITS.outputCharsMax, String(long.length));
  assert.ok(long.endsWith('…'));
  assert.ok(!long.includes('**'));
  assert.ok(!/\s…$/.test(long), 'no space before the ellipsis');
  assert.equal(plainDescription(GSAP, 40).length <= 40, true);
});

test('descriptions: nothing left, nothing given, and huge or hostile input stay bounded', () => {
  assert.equal(plainDescription(undefined), undefined);
  assert.equal(plainDescription('   '), undefined);
  assert.equal(plainDescription('<p></p>'), undefined);
  assert.equal(plainDescription('a\u0000b\u0007c'), 'a b c');
  const huge = plainDescription('word '.repeat(200_000));
  assert.ok(huge.length <= DESCRIPTION_LIMITS.outputCharsMax);
  const nested = plainDescription('*'.repeat(50_000) + 'x' + '_'.repeat(50_000));
  assert.ok(nested === undefined || nested.length <= DESCRIPTION_LIMITS.outputCharsMax);
  assert.throws(() => plainDescription('x', 3), /leaves room for a word/);
});

test('marks: only for something to look at, the worst severity named, and no-use never in "Not recognized"', () => {
  assert.deepEqual(rowMarks(row('fine'), []), []);
  const many = rowMarks(
    row('tiny', {
      installed: undefined,
      uses: [],
      warnings: [{ kind: 'peer-missing', peer: 'react', range: '^18' }, { kind: 'not-installed' }],
      latest: { kind: 'checked', version: '2.0.0', update: 'major', deprecated: false },
    }),
    [advisory('tiny', 'low'), advisory('tiny', 'critical'), advisory('other', 'high')],
  );
  assert.deepEqual(
    many.map((mark) => mark.kind),
    ['security', 'warning', 'update', 'not-installed', 'no-use'],
  );
  assert.equal(many[0].severity, 'critical');
  assert.equal(many[0].count, 2, 'only its own advisories');
  assert.equal(many[1].count, 1, 'not-installed is its own mark, not a warning');
  assert.deepEqual(rowMarks(row('x', { uses: [], group: 'unknown' }), []), []);
  assert.equal(needsAttention([{ kind: 'no-use' }]), false);
  assert.equal(needsAttention([{ kind: 'update', update: 'small', version: '1.1.0' }]), true);
  assert.deepEqual(rowMarks(row('same', { latest: { kind: 'checked', version: '1.0.0', update: 'none', deprecated: false } }), []), []);
});

test('sections: by purpose in a fixed order, Other last, a row stays in its group whatever the checks found', () => {
  const update = { kind: 'checked', version: '1.1.0', update: 'small', deprecated: false };
  const rows = [
    row('zod', { uses: ['code'] }),
    row('prettier', { group: 'build', section: 'devDependencies' }),
    row('@fontsource/inter', { uses: ['styles'] }),
    row('gsap', { latest: update }),
    row('@astrojs/mdx', { integration: true, uses: ['integration'] }),
    row('astro', { uses: ['astro'] }),
    row('@astrojs/check', { group: 'build' }),
    row('@types/node', { group: 'build' }),
    row('my-css-kit', { uses: ['styles'] }),
    row('astro-icon', { integration: true }),
  ];
  const words = (each) => (each.name === 'prettier' ? 'Keeps code neatly formatted.' : '');
  const all = sections.packageSections(rows, [advisory('zod', 'high')], '', words);
  assert.deepEqual(
    all.map((section) => `${section.id}:${section.rows.map((each) => each.row.name).join(',')}`),
    ['astro:astro,@astrojs/mdx,astro-icon', 'design:gsap,my-css-kit', 'fonts:@fontsource/inter', 'tools:@astrojs/check,@types/node,prettier', 'other:zod'],
    'Astro first in its group; a security issue (zod) or an update (gsap) never moves a row',
  );
  assert.equal(all.at(-1)?.id, 'other', 'Other is always last');
  assert.deepEqual(
    sections.packageSections(rows, [], 'NEATLY format', words).map((section) => section.id),
    ['tools'],
  );
  assert.deepEqual(sections.packageSections(rows, [], 'nothing-like-this', words), []);
  assert.deepEqual(sections.packageSections([], [], '', words), []);
});

test('sections: short ones start open, long ones closed; an empty one is never drawn', () => {
  const short = { id: 'design', rows: Array.from({ length: sections.LIST_LIMITS.openRowsMax }, (_, index) => ({ row: row(`p${index}`), marks: [] })) };
  const long = { id: 'design', rows: Array.from({ length: sections.LIST_LIMITS.openRowsMax + 1 }, (_, index) => ({ row: row(`p${index}`), marks: [] })) };
  assert.equal(sections.sectionOpenByDefault(short), true);
  assert.equal(sections.sectionOpenByDefault(long), false);
  assert.throws(() => sections.sectionOpenByDefault({ id: 'other', rows: [] }), /only non-empty sections/);
});

test('sections: a 400-row list is sorted into sections in bounded time, each row once', () => {
  const rows = Array.from({ length: 400 }, (_, index) => row(`package-${index}`, { group: ['site', 'build', 'unknown'][index % 3] }));
  // 500 ms on the reference machine, scaled by a calibration measured in this run: a loaded runner is slower
  // for everything, and an absolute bound would fail there while the sort is as linear as ever.
  const elapsedMsMax = 500 * measureSpeedFactor();
  const started = performance.now();
  const listed = sections.packageSections(rows, [], '', () => '');
  assert.equal(
    listed.reduce((total, section) => total + section.rows.length, 0),
    400,
  );
  assert.ok(performance.now() - started < elapsedMsMax);
});

test('stored open states are parsed key by key; anything else is dropped', () => {
  assert.deepEqual(parseSectionChoices({ astro: false, design: true, tools: 'yes', attention: true }), { astro: false, design: true });
  assert.deepEqual(parseSectionChoices(JSON.parse('null')), {});
  assert.deepEqual(parseSectionChoices('site'), {});
  assert.deepEqual(parseSectionChoices([true, false]), {});
});

test('the arrow keys move within the stops and nowhere else', () => {
  assert.equal(sections.stopIndex('ArrowDown', 0, 3), 1);
  assert.equal(sections.stopIndex('ArrowDown', 2, 3), 2);
  assert.equal(sections.stopIndex('ArrowUp', 0, 3), 0);
  assert.equal(sections.stopIndex('Home', 2, 3), 0);
  assert.equal(sections.stopIndex('End', 0, 3), 2);
  assert.equal(sections.stopIndex('a', 0, 3), -1);
  assert.throws(() => sections.stopIndex('ArrowDown', 3, 3), /among the stops/);
});

test('add suggestions: bounded, unique, every group has words, Fonts opens a screen', () => {
  const list = suggestions.SUGGESTIONS;
  assert.ok(list.length <= suggestions.SUGGESTIONS_MAX);
  const names = list.filter((each) => each.kind === 'package').map((each) => each.name);
  assert.equal(new Set(names).size, names.length);
  assert.deepEqual(names.slice(0, 3), ['gsap', 'motion', 'lenis']);
  assert.ok(list.some((each) => each.kind === 'fonts'));
  const grouped = suggestions.suggestionsByGroup();
  assert.deepEqual(
    grouped.map((each) => each.group),
    ['animation', 'ui', 'icons', 'forms', 'images'],
  );
  for (const each of suggestions.SUGGESTION_GROUPS) {
    assert.ok(suggestions.GROUP_KEYS[each].startsWith('packages.suggest.group.'));
  }
  assert.throws(() => suggestions.suggestionsByGroup(Array.from({ length: suggestions.SUGGESTIONS_MAX + 1 }, () => list[0])), /bounded/);
  assert.ok(suggestions.NEEDS_SETUP.has('sharp'));
  assert.ok(suggestions.NEEDS_SETUP.has('esbuild'));
  assert.ok(!suggestions.NEEDS_SETUP.has('gsap'));
});

test('very new: under 14 days since first publish; unknown, unreadable or future dates are not new', () => {
  const now = Date.parse('2026-12-02T12:00:00.000Z');
  const day = 24 * 3600_000;
  const iso = (ms) => new Date(ms).toISOString();
  assert.equal(suggestions.VERY_NEW_DAYS, 14);
  assert.equal(suggestions.isVeryNew(iso(now - 3 * day), now), true);
  assert.equal(suggestions.isVeryNew(iso(now - 14 * day + 1), now), true, 'just inside the bound');
  assert.equal(suggestions.isVeryNew(iso(now - 14 * day), now), false, 'the bound itself is not new');
  assert.equal(suggestions.isVeryNew(iso(now - 400 * day), now), false);
  assert.equal(suggestions.isVeryNew(undefined, now), false);
  assert.equal(suggestions.isVeryNew('soon', now), false);
  assert.equal(suggestions.isVeryNew(iso(now + day), now), false, 'a date after now is not trusted');
  assert.throws(() => suggestions.isVeryNew(iso(now), Number.NaN), /now is a time/);
});

const files = loadRenderer('src/features/packages/fileNames.ts');
const label = (each) => (each.folders === undefined ? each.name : `${each.folders}/${each.name}`);

test('short file names: unique names alone, components without folders or extension, others keep the extension', () => {
  const names = files.shortNames([
    'src/components/content/AboutTimeline.astro',
    'src/components/home/HeroHome.astro',
    'astro.config.mjs',
    'src/content.config.ts',
    'src/lib/content.ts',
    'src/pages/index.astro',
    'src/styles/global.css',
  ]);
  assert.deepEqual(names.map(label), ['AboutTimeline', 'HeroHome', 'astro.config.mjs', 'content.config.ts', 'content.ts', 'index', 'global.css']);
  assert.deepEqual(
    names.map((each) => each.kind),
    ['component', 'component', 'config', 'config', 'code', 'page', 'style'],
  );
});

test('short file names: duplicates get the fewest trailing folders, three-way with shared parents, Windows paths, repeats', () => {
  assert.deepEqual(files.shortNames(['src/components/global/Motion.astro', 'src/components/content/Motion.astro', 'src/components/Hero.astro']).map(label), [
    'global/Motion',
    'content/Motion',
    'Hero',
  ]);
  assert.deepEqual(
    files.shortNames(['src/a/global/Motion.astro', 'src/b/global/Motion.astro', 'src/content/Motion.astro']).map(label),
    ['a/global/Motion', 'b/global/Motion', 'content/Motion'],
    'only the names still shared grow',
  );
  assert.deepEqual(files.shortNames(['src\\components\\global\\Motion.astro', 'src/components/content/Motion.astro']).map(label), [
    'global/Motion',
    'content/Motion',
  ]);
  assert.deepEqual(files.shortNames(['src/x/A.astro', 'src/x/A.astro', './src/x/A.astro']).map(label), ['A'], 'the same file listed twice is one row');
  assert.deepEqual(
    files.shortNames(['src/x/Card.astro', 'src/x/Card.tsx']).map(label),
    ['Card.astro', 'Card.tsx'],
    'same folder, two kinds: the extension tells them apart',
  );
  assert.deepEqual(files.shortNames([]), []);
});

test('file kinds: config files, pages, components, styles, content, code', () => {
  const kind = files.fileKindOf;
  assert.equal(kind('astro.config.mjs'), 'config');
  assert.equal(kind('tailwind.config.ts'), 'config');
  assert.equal(kind('package.json'), 'config');
  assert.equal(kind('src/pages/blog/[slug].astro'), 'page');
  assert.equal(kind('src/pages/rss.xml.ts'), 'code');
  assert.equal(kind('src/layouts/Base.astro'), 'component');
  assert.equal(kind('src/components/Island.tsx'), 'component');
  assert.equal(kind('src/styles/x.scss'), 'style');
  assert.equal(kind('src/content/blog/post.md'), 'content');
  assert.equal(kind('src/scripts/motion.ts'), 'code');
  assert.throws(() => kind(''), /has a path/);
});

// The details window's "Where it's used" tabs and its verdicts: every file in exactly one tab, the tabs in a fixed
// order with only those that have files, a layout told from a component, a filter that narrows every tab while the
// counts stay, and the update verdict and Update's reason for each state of the update check.
const usedIn = loadRenderer('src/features/packages/usedInGroups.ts');
const at = (path, ...lines) => ({ path, spots: lines.map((line) => ({ line, column: 1 })) });

test('used in: tabs by kind in a fixed order, a layout apart from components, places kept, a filter keeps counts', () => {
  const files = [
    at('src/components/global/Motion.astro', 13, 40),
    at('src/layouts/Base.astro', 4),
    at('src/pages/index.astro', 2),
    at('astro.config.mjs'),
    at('package.json', 9),
    at('src/scripts/scroll.ts', 1),
    at('src/styles/motion.css', 1),
    at('src/content/posts/a.md', 1),
  ];
  const groups = usedIn.usedInGroups(files, '');
  assert.deepEqual(
    groups.map((group) => `${group.tab}:${group.count}`),
    ['components:1', 'pages:1', 'layouts:1', 'config:2', 'scripts:1', 'other:2'],
  );
  assert.deepEqual(groups[0].files[0].spots, [
    { line: 13, column: 1 },
    { line: 40, column: 1 },
  ]);
  const filtered = usedIn.usedInGroups(files, 'MOTION');
  assert.deepEqual(
    filtered.map((group) => `${group.tab}:${group.count}:${group.files.length}`),
    ['components:1:1', 'pages:1:0', 'layouts:1:0', 'config:2:0', 'scripts:1:0', 'other:2:1'],
    'a filter narrows the files, never the counts or the tabs',
  );
  assert.deepEqual(usedIn.usedInGroups([], ''), [], 'no files: no tabs');
  assert.equal(usedIn.shownTab(groups, 'layouts'), 'layouts');
  assert.equal(usedIn.shownTab(usedIn.usedInGroups([at('src/pages/a.astro')], ''), 'layouts'), 'pages', 'a tab that is gone falls back to the first');
  assert.equal(usedIn.shownTab([], undefined), undefined);
  assert.equal(usedIn.usedInTabOf({ path: 'src/layouts/deep/Shell.astro', kind: 'component' }), 'layouts');
  assert.equal(
    usedIn.usedInTabOf({ path: 'src/components/layoutsGrid.astro', kind: 'component' }),
    'components',
    'a name that contains "layouts" is not a layout',
  );
});

const sectionsView = loadRenderer('src/features/packages/PackageDetailsSections.tsx');
const dialogView = loadRenderer('src/features/packages/PackageDetailsDialog.tsx');

test('the verdict under the versions and why Update is off, for every state of the update check', () => {
  const checked = (update) => ({ kind: 'checked', version: '2.0.0', update, deprecated: false });
  assert.equal(sectionsView.versionVerdict(row('a', { installed: undefined })), 'not-installed');
  assert.equal(sectionsView.versionVerdict(row('a', { latest: checked('small') })), 'small');
  assert.equal(sectionsView.versionVerdict(row('a', { latest: checked('major') })), 'major');
  assert.equal(sectionsView.versionVerdict(row('a', { latest: checked('none') })), 'up-to-date');
  assert.equal(sectionsView.versionVerdict(row('a', { latest: checked('unknown') })), 'up-to-date');
  assert.equal(sectionsView.versionVerdict(row('a', { latest: { kind: 'failed' } })), 'failed');
  assert.equal(sectionsView.versionVerdict(row('a', { latest: { kind: 'private' } })), 'private');
  assert.equal(sectionsView.versionVerdict(row('a')), 'not-checked');
  const translate = (key) => key;
  assert.equal(dialogView.updateBlock(translate, row('a', { latest: checked('small') }), undefined), undefined);
  assert.equal(dialogView.updateBlock(translate, row('a', { latest: checked('small') }), 'Only looking'), 'Only looking', 'a blocked screen wins');
  assert.equal(dialogView.updateBlock(translate, row('a', { latest: checked('none') }), undefined), 'packages.details.updateNone');
  assert.equal(dialogView.updateBlock(translate, row('a'), undefined), 'packages.details.updateUnchecked');
  assert.equal(dialogView.updateBlock(translate, row('a', { latest: { kind: 'private' } }), undefined), 'packages.details.updatePrivate');
  assert.equal(dialogView.updateTarget(row('a', { latest: checked('major') })), '2.0.0');
  assert.equal(dialogView.updateTarget(row('a', { latest: checked('none') })), undefined);
  assert.equal(dialogView.registryPage({ name: '@astrojs/mdx', source: 'registry' }), 'https://www.npmjs.com/package/@astrojs/mdx');
  assert.equal(dialogView.registryPage({ name: 'ui', source: 'local' }), undefined, 'a local package has no registry page');
});

const picks = loadRenderer('src/features/packages/updatePicks.ts');
const help = loadRenderer('src/features/packages/helpTopics.tsx');
const { jobStep, outputCommands } = loadRenderer('src/features/packages/JobProgress.tsx');

test('update all: small updates first and ticked, major ones apart and never ticked; private and missing left out', () => {
  const checked = (version, update) => ({ kind: 'checked', version, update, deprecated: false });
  const rows = [
    row('zod', { latest: checked('1.4.0', 'small') }),
    row('lenis', { latest: checked('2.0.0', 'major') }),
    row('gsap', { installed: '3.12.5', latest: checked('3.13.0', 'small') }),
    row('same', { latest: checked('1.0.0', 'none') }),
    row('local-ui', { source: 'local', latest: { kind: 'private' } }),
    row('gone', { installed: undefined, latest: checked('2.0.0', 'unknown') }),
    row('unchecked'),
  ];
  const candidates = picks.updateCandidates(rows);
  assert.deepEqual(
    candidates.map((each) => `${each.name}:${each.kind}`),
    ['gsap:small', 'zod:small', 'lenis:major'],
  );
  const ticked = picks.defaultPicks(candidates);
  assert.deepEqual([...ticked], ['gsap', 'zod']);
  assert.equal(picks.picksNeedReview(candidates, ticked), false, 'small updates run at once');
  assert.equal(picks.picksNeedReview(candidates, new Set([...ticked, 'lenis'])), true, 'a major one is reviewed first');
  assert.deepEqual(picks.changeOfPicks(candidates, new Set()), undefined);
  assert.deepEqual(picks.changeOfPicks(candidates, new Set(['zod'])), { kind: 'update', name: 'zod', version: '1.4.0' });
  assert.deepEqual(picks.changeOfPicks(candidates, ticked), {
    kind: 'update-many',
    updates: [
      { name: 'gsap', version: '3.13.0' },
      { name: 'zod', version: '1.4.0' },
    ],
  });
  assert.deepEqual(picks.updateCandidates([]), []);
  const many = Array.from({ length: 400 }, (_, index) => row(`p${index}`, { latest: checked('1.1.0', 'small') }));
  assert.equal(picks.defaultPicks(picks.updateCandidates(many)).size, 400, 'every small update is offered, never a fixed few');
});

test('help: every topic has a key, every plain reason says why, the marks name only known ones', () => {
  assert.ok(help.HELP_TOPICS.length >= 18);
  for (const topic of help.HELP_TOPICS) {
    assert.match(help.HELP_KEYS[topic], /^packages\./, topic);
    assert.deepEqual(help.helped(topic), { 'data-help': topic });
  }
  for (const [reason, why] of Object.entries(help.PLAIN_REASONS)) {
    assert.ok(why.length > 20 && why.endsWith('.'), reason);
    assert.deepEqual(help.plain(reason), { 'data-plain': reason });
  }
});

test('progress: a step of the run, determinate, putting back is the last step; the output names its commands', () => {
  assert.deepEqual(jobStep('saving'), { step: 1, count: 4 });
  assert.deepEqual(jobStep('installing'), { step: 2, count: 4 });
  assert.deepEqual(jobStep('building'), { step: 4, count: 4 });
  assert.deepEqual(jobStep('restoring'), { step: 4, count: 4 });
  assert.deepEqual(outputCommands('> npm install gsap@3.13.0 --save-prod\n\nadded 1 package\n> Building once more\n> pnpm add x\necho not a command line\n'), [
    'npm install gsap@3.13.0 --save-prod',
    'pnpm add x',
  ]);
  assert.deepEqual(outputCommands(''), []);
});

const virtual = loadRenderer('src/features/packages/VirtualRows.tsx');

test('a long list window: the items under the box and a few either side, clamped at both ends; scrolling brings an item into view', () => {
  const { itemPx, overscanItems } = virtual.VIRTUAL_LIMITS;
  assert.deepEqual(virtual.windowOf(0, 600, 3000), { first: 0, last: Math.ceil(600 / itemPx) + overscanItems });
  assert.deepEqual(
    virtual.windowOf(3000 * itemPx, 600, 3000),
    { first: 3000 - overscanItems, last: 2999 },
    'scrolled past the end: the last item and a few before it',
  );
  assert.deepEqual(virtual.windowOf(-50, 600, 5), { first: 0, last: 4 });
  assert.throws(() => virtual.windowOf(0, 600, 0), /a list with items/);
  assert.throws(() => virtual.windowOf(0, 0, 10), /has a height/);
  assert.equal(virtual.scrollFor(0, 900, 600), 0, 'above the box: scroll up to it');
  assert.equal(virtual.scrollFor(100, 0, 600), 101 * itemPx - 600, 'below the box: scroll until its bottom shows');
  assert.equal(virtual.scrollFor(10, 0, 600), 0, 'already in view: no scroll');
});
