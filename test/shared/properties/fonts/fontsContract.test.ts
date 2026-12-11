// Goal: every request the Fonts screen sends and every reply it reads is parsed at the boundary, so a bad
// shape fails there with nothing written; names, variables and closest-name suggestions follow one rule on both
// sides. Method: one known-good value per parser, then each known-bad shape (wrong type, out of range, too long,
// path escapes, unknown codes) asserted to throw; the name helpers given typical and hostile names.
import assert from 'node:assert/strict';
import test from 'node:test';
import { parseFontInspectRequest, parseFontRevertRequest, parseFontSetupRequest } from '#dist/shared/properties/fonts/fontsContract.js';
import { parseFontInspection, parseFontPlan, parseFontsResult, parseFontsState } from '#dist/shared/properties/fonts/fontsReplies.js';
import { closestName, cssVariableFor, isBuiltInFamily, isCssVariable, isFamilyName, slugOf } from '#dist/shared/properties/fonts/fontNames.js';

const DIGEST = 'a'.repeat(64);

const SETUP = {
  revision: DIGEST,
  family: 'Clash Display',
  cssVariable: '--font-clash-display',
  fallback: 'sans-serif',
  preload: false,
  head: 'src/layouts/Base.astro',
  source: { kind: 'upload', faces: [{ token: DIGEST, weight: '100 900', style: 'italic' }] },
};

const ONLINE = { ...SETUP, source: { kind: 'online', provider: 'google', weights: [400, 700], italic: true, subsets: ['latin', 'latin-ext'] } };

test('good setup requests parse to the same value', () => {
  assert.deepEqual(parseFontSetupRequest(SETUP), SETUP);
  assert.deepEqual(parseFontSetupRequest(ONLINE), ONLINE);
  const withoutHead = parseFontSetupRequest({ ...SETUP, head: undefined });
  assert.equal(withoutHead.head, undefined);
});

test('each bad setup request is refused', () => {
  const bad: readonly unknown[] = [
    undefined,
    'setup',
    { ...SETUP, revision: 7 },
    { ...SETUP, family: '' },
    { ...SETUP, family: ' Padded' },
    { ...SETUP, family: 'Quote"Name' },
    { ...SETUP, cssVariable: 'font-a' },
    { ...SETUP, cssVariable: '--a; color: red' },
    { ...SETUP, fallback: 'cursive' },
    { ...SETUP, preload: 'yes' },
    { ...SETUP, head: '../outside.astro' },
    { ...SETUP, head: '/etc/passwd' },
    { ...SETUP, head: 'src\\layouts\\Base.astro' },
    { ...SETUP, source: { kind: 'upload', faces: [] } },
    { ...SETUP, source: { kind: 'upload', faces: [{ token: DIGEST, weight: '1200', style: 'normal' }] } },
    { ...SETUP, source: { kind: 'upload', faces: [{ token: DIGEST, weight: '900 100', style: 'normal' }] } },
    { ...SETUP, source: { kind: 'upload', faces: [{ token: DIGEST, weight: '400', style: 'oblique' }] } },
    { ...SETUP, source: { kind: 'file', path: '/tmp/x' } },
    { ...ONLINE, source: { ...ONLINE.source, provider: 'adobe' } },
    { ...ONLINE, source: { ...ONLINE.source, weights: [450] } },
    { ...ONLINE, source: { ...ONLINE.source, weights: [] } },
    { ...ONLINE, source: { ...ONLINE.source, subsets: ['Latin!'] } },
    { ...ONLINE, source: { ...ONLINE.source, italic: 1 } },
  ];
  for (const input of bad) {
    assert.throws(() => parseFontSetupRequest(input), JSON.stringify(input));
  }
});

test('inspect and revert requests take only what they need', () => {
  assert.deepEqual(parseFontInspectRequest({ paths: ['/Users/me/Inter.woff2', 'C:\\Fonts\\a.ttf'] }), {
    paths: ['/Users/me/Inter.woff2', 'C:\\Fonts\\a.ttf'],
    projectFiles: [],
  });
  assert.deepEqual(parseFontInspectRequest({ paths: [], projectFiles: ['src/assets/fonts/inter.woff2'] }), {
    paths: [],
    projectFiles: ['src/assets/fonts/inter.woff2'],
  });
  assert.throws(() => parseFontInspectRequest({ paths: [], projectFiles: ['../inter.woff2'] }));
  const chosen = Array.from({ length: 500 }, (_, index) => `f/${index}.woff2`);
  assert.deepEqual(parseFontInspectRequest({ paths: [], projectFiles: chosen }).projectFiles, chosen);
  assert.throws(() => parseFontInspectRequest({ paths: ['relative.woff2'] }));
  assert.equal(parseFontInspectRequest({ paths: Array.from({ length: 500 }, () => '/a.ttf') }).paths.length, 500);
  assert.throws(() => parseFontInspectRequest({ paths: ['/a\0b.ttf'] }));
  assert.deepEqual(parseFontRevertRequest({ token: 'abc-1', direction: 'undo' }), { token: 'abc-1', direction: 'undo' });
  assert.throws(() => parseFontRevertRequest({ token: '../x', direction: 'undo' }));
  assert.throws(() => parseFontRevertRequest({ token: 'abc', direction: 'sideways' }));
});

const STATE = {
  revision: DIGEST,
  support: { kind: 'supported', version: '7.4.13' },
  config: { kind: 'plain', file: 'astro.config.mjs' },
  families: [
    {
      kind: 'family',
      name: 'Inter',
      cssVariable: '--font-inter',
      provider: 'local',
      detail: { kind: 'none' },
      weights: undefined,
      styles: undefined,
      subsets: undefined,
      fallbacks: ['sans-serif'],
      faces: [{ file: 'src/assets/fonts/inter.woff2', weight: '400', style: 'normal', bytes: 1000 }],
      uses: [{ kind: 'tag', file: 'src/layouts/Base.astro', line: 8 }],
      roles: ['--primary-family'],
      advanced: {
        fallbacks: { kind: 'value', value: ['sans-serif'] },
        optimizedFallbacks: { kind: 'unset' },
        display: { kind: 'value', value: 'swap' },
        subsets: { kind: 'unset' },
        formats: { kind: 'unset' },
        unicodeRange: { kind: 'unset' },
        featureSettings: { kind: 'code' },
        variationSettings: { kind: 'unset' },
        stretch: { kind: 'unset' },
        variableAxis: { kind: 'unset' },
      },
      code: "{\n  name: 'Inter',\n}",
    },
    { kind: 'code', position: 1 },
  ],
  other: [{ kind: 'loose-file', family: undefined, file: 'public/fonts/old.woff', movable: false, code: undefined, bytes: 2048 }],
  heads: [{ file: 'src/layouts/Base.astro', pages: 3, hasFontTag: true }],
  problems: [{ code: 'tag-not-configured', subject: '--font-clash', file: 'src/layouts/Base.astro', line: 9, suggestion: undefined }],
  folder: 'src/assets/fonts',
  block: undefined,
  roles: [{ variable: '--primary-family', purpose: 'body', file: 'src/styles/global.css', line: 1, target: '--font-inter', editable: true }],
  weightUses: [{ weight: 700, uses: 12 }],
  italicUses: 0,
  unfinished: undefined,
};

test('a good state parses, and each bad shape of it is refused', () => {
  assert.deepEqual(JSON.parse(JSON.stringify(parseFontsState(STATE))), JSON.parse(JSON.stringify(STATE)));
  const bad: readonly unknown[] = [
    { ...STATE, revision: undefined },
    { ...STATE, support: { kind: 'maybe' } },
    // An untested Astro must come with a reason to only look.
    { ...STATE, support: { kind: 'untested', version: '5.0.0' } },
    { ...STATE, config: { kind: 'plain', file: '../astro.config.mjs' } },
    { ...STATE, families: [{ kind: 'family' }] },
    { ...STATE, families: [{ kind: 'mystery' }] },
    // An Adobe provider names at least one web project.
    { ...STATE, families: [{ ...STATE.families[0], detail: { kind: 'adobe', projects: [] } }] },
    { ...STATE, problems: [{ code: 'on-fire', subject: 'x' }] },
    { ...STATE, heads: [{ file: '/abs.astro', pages: 1, hasFontTag: false }] },
    { ...STATE, folder: '' },
    { ...STATE, block: 'because' },
    { ...STATE, other: [{ kind: 'loose-file', family: undefined, file: 'a.woff' }] },
    { ...STATE, roles: [{ variable: '--x', purpose: 'everything', editable: true }] },
    { ...STATE, weightUses: [{ weight: 1001, uses: 1 }] },
    { ...STATE, italicUses: -1 },
    { ...STATE, unfinished: ['../outside.css'] },
  ];
  for (const input of bad) {
    assert.throws(() => parseFontsState(input), JSON.stringify(input).slice(0, 120));
  }
});

test('a state of any size parses whole', () => {
  const family = STATE.families[0];
  const use = { kind: 'css', file: 'src/styles/global.css', line: 1 };
  const large = {
    ...STATE,
    families: Array.from({ length: 600 }, () => ({
      ...family,
      faces: Array.from({ length: 80 }, () => family?.kind === 'family' && family.faces?.[0]),
    })),
    other: Array.from({ length: 3_000 }, () => STATE.other[0]),
    problems: Array.from({ length: 900 }, () => STATE.problems[0]),
    roles: Array.from({ length: 600 }, () => STATE.roles[0]),
  };
  const used = { ...large, families: [{ ...family, uses: Array.from({ length: 5_000 }, () => use) }, ...large.families.slice(1)] };
  const parsed = parseFontsState(used);
  assert.equal(parsed.families.length, 600);
  assert.equal(parsed.other.length, 3_000);
  assert.equal(parsed.problems.length, 900);
  assert.equal(parsed.roles.length, 600);
  const first = parsed.families[0];
  assert.equal(first?.kind === 'family' ? first.uses.length : 0, 5_000);
});

test('inspection, plan and result replies are parsed', () => {
  const ready = {
    kind: 'ready',
    token: DIGEST,
    name: 'a.woff2',
    format: 'woff2',
    bytes: 10,
    family: 'A',
    weight: 400,
    style: 'normal',
    axes: [{ tag: 'wght', min: 100, max: 900 }],
    license: undefined,
    existing: undefined,
  };
  assert.equal(parseFontInspection({ files: [ready, { kind: 'refused', name: 'b', reason: 'damaged' }] }).files.length, 2);
  assert.equal(parseFontInspection({ files: Array.from({ length: 200 }, () => ({ ...ready, bytes: 90 * 1024 * 1024 })) }).files.length, 200);
  assert.throws(() => parseFontInspection({ files: [{ ...ready, format: 'eot' }] }));
  assert.throws(() => parseFontInspection({ files: [{ ...ready, axes: [{ tag: 'wght', min: 'a', max: 1 }] }] }));
  assert.throws(() => parseFontInspection({ files: [{ kind: 'refused', name: 'b', reason: 'cursed' }] }));
  assert.deepEqual(parseFontPlan({ changes: [{ kind: 'edit-config', file: 'astro.config.mjs', added: '{}' }], notes: [] }).changes.length, 1);
  const note = { kind: 'weight-in-use', subject: '700', file: undefined, line: undefined, count: 12 };
  assert.equal(parseFontPlan({ changes: [{ kind: 'remove-file', file: 'src/a.woff2' }], notes: [note] }).notes.length, 1);
  assert.throws(() => parseFontPlan({ changes: [{ kind: 'delete-everything', file: 'x' }], notes: [] }));
  assert.throws(() => parseFontPlan({ changes: [], notes: [{ ...note, kind: 'gossip' }] }));
  const change = { kind: 'remove-file', file: 'src/a.woff2' };
  const plan = parseFontPlan({ changes: Array.from({ length: 900 }, () => change), notes: Array.from({ length: 900 }, () => note) });
  assert.equal(plan.changes.length, 900);
  assert.equal(plan.notes.length, 900);
  assert.deepEqual(
    parseFontsResult({ ok: false, error: { code: 'changed' } }, () => 1),
    { ok: false, error: { code: 'changed' } },
  );
  assert.throws(() => parseFontsResult({ ok: false, error: { code: 'whatever' } }, () => 1));
});

test('names, variables and suggestions follow one rule', () => {
  assert.equal(cssVariableFor('Clash Display'), '--font-clash-display');
  assert.equal(cssVariableFor('Señor Grotesk'), '--font-senor-grotesk');
  assert.equal(cssVariableFor('***'), '--font-custom');
  assert.equal(slugOf('  '), undefined);
  assert.equal(isCssVariable('--font-a'), true);
  assert.equal(isCssVariable('--1'), false);
  assert.equal(isFamilyName('Noto Sans JP'), true);
  assert.equal(isFamilyName('a;b'), false);
  assert.equal(isBuiltInFamily('SANS-SERIF'), true);
  assert.equal(isBuiltInFamily('Times New Roman'), true);
  assert.equal(isBuiltInFamily('Comic Neue'), false);
  assert.equal(closestName('--font-intr', ['--font-inter', '--font-mono']), '--font-inter');
  assert.equal(closestName('--font-clash', ['--font-inter']), undefined);
  assert.equal(closestName('x'.repeat(500), ['--font-inter']), undefined);
});
