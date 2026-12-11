// Goal: the Fonts service finds what is wrong with a site's fonts (Astro's FontFamilyNotFound among them) and
// repairs it; a setup writes exactly the files it previewed, in a safe order, and one undo takes every one of
// them back; a change that would land on a file edited meanwhile, or fail part way, leaves the project as it
// was; files are checked by their contents and within the approved limits; and a caller without Fonts, Code
// and Assets permission can look but change nothing. Method: temporary projects built file by file (with a
// stand-in installed Astro), driven through the same service Desktop calls, with the whole folder compared
// before and after, and a file port that fails on chosen steps.
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import test from 'node:test';
import { plainFontPort } from '#dist/electron/project/fonts/fontFiles.js';
import type { FontService } from '#dist/electron/project/fonts/fontService.js';
import { testFontService } from '../../../helpers/fontServiceHost.ts';
import type { FontFilePort } from '#dist/electron/project/fonts/fontStore.js';
import { parseFontInspection, parseFontsChanged, parseFontsState } from '#dist/shared/properties/fonts/fontsReplies.js';
import type { FontSetupRequest, FontsResult, FontsState } from '#dist/shared/properties/fonts/fontsContract.js';
import { sfnt, woff, woff2 } from '../../../helpers/fontFiles.ts';

const ALL = { fonts: true, code: true, assets: true };

const CONFIG = [
  "import { defineConfig, fontProviders } from 'astro/config';",
  '',
  'export default defineConfig({',
  '  fonts: [',
  "    { name: 'Inter', cssVariable: '--font-inter', provider: fontProviders.local(), options: { variants: [{ weight: 400, style: 'normal', src: ['./src/assets/fonts/inter.woff2'] }] } },",
  '  ],',
  '});',
  '',
].join('\n');

const LAYOUT = [
  '---',
  "import { Font } from 'astro:assets';",
  "import '../styles/global.css';",
  '---',
  '<html>',
  '  <head>',
  '    <meta charset="utf-8" />',
  '    <Font cssVariable="--font-inter" />',
  '    <Font cssVariable="--font-clash" />',
  '  </head>',
  '  <body><slot /></body>',
  '</html>',
  '',
].join('\n');

function project(files: Readonly<Record<string, string | Buffer>> = {}): string {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-fonts-')));
  const all: Record<string, string | Buffer> = {
    'package.json': '{ "dependencies": { "astro": "^7" } }\n',
    'node_modules/astro/package.json': '{ "name": "astro", "version": "7.4.13" }\n',
    'astro.config.mjs': CONFIG,
    'src/assets/fonts/inter.woff2': woff2({ family: 'Inter' }),
    'src/layouts/Base.astro': LAYOUT,
    'src/pages/index.astro': "---\nimport Base from '../layouts/Base.astro';\n---\n<Base><h1>Hi</h1></Base>\n",
    'src/styles/global.css':
      ':root { --primary-family: var(--font-inter), sans-serif; }\nbody { font-family: var(--primary-family); }\nh1 { font-family: "Comic Neue", serif; }\np { font-family: var(--font-missing); }\ncode { font-family: Menlo, monospace; }\n',
    'public/fonts/old.woff': woff({ family: 'Old' }),
    ...files,
  };
  for (const [file, content] of Object.entries(all)) {
    const target = path.join(root, file);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, content);
  }
  return root;
}

function contents(root: string): Readonly<Record<string, string>> {
  const found: Record<string, string> = {};
  for (const entry of fs.readdirSync(root, { recursive: true, withFileTypes: true })) {
    if (entry.isFile()) {
      const file = path.join(entry.parentPath, entry.name);
      found[path.relative(root, file).split(path.sep).join('/')] = fs.readFileSync(file).toString('base64');
    }
  }
  return found;
}

function value<T>(result: FontsResult<T>): T {
  assert.ok(result.ok, result.ok ? '' : result.error.code);
  return result.value;
}

function code<T>(result: FontsResult<T>): string {
  assert.ok(!result.ok, 'refused');
  return result.error.code;
}

function read(service: FontService, root: string): FontsState {
  const state = value(service.read(root, ALL));
  // Every reply passes the screen's own parser unchanged.
  assert.deepEqual(JSON.parse(JSON.stringify(parseFontsState(JSON.parse(JSON.stringify(state))))), JSON.parse(JSON.stringify(state)));
  return state;
}

function chosen(root: string, name: string, bytes: Buffer): string {
  const folder = path.join(path.dirname(root), `${path.basename(root)}-chosen`);
  fs.mkdirSync(folder, { recursive: true });
  fs.writeFileSync(path.join(folder, name), bytes);
  return path.join(folder, name);
}

test('the finder explains FontFamilyNotFound and the other mismatches, and says only what it can stand behind', () => {
  const root = project();
  const state = read(testFontService({ port: plainFontPort }), root);
  assert.equal(state.block, undefined);
  assert.deepEqual(state.support, { kind: 'supported', version: '7.4.13' });
  const problems = state.problems.map((problem) => [problem.code, problem.subject, problem.file, problem.line]);
  assert.deepEqual(problems, [
    ['tag-not-configured', '--font-clash', 'src/layouts/Base.astro', 9],
    ['variable-undefined', '--font-missing', 'src/styles/global.css', 4],
    ['name-not-loaded', 'Comic Neue', 'src/styles/global.css', 3],
  ]);
  const inter = state.families[0];
  assert.ok(inter?.kind === 'family');
  assert.deepEqual(inter.roles, ['--primary-family']);
  assert.deepEqual(
    inter.uses.map((use) => `${use.kind}:${use.file}:${use.line}`),
    ['tag:src/layouts/Base.astro:8', 'css:src/styles/global.css:1', 'css:src/styles/global.css:2'],
  );
  assert.deepEqual(state.heads, [{ file: 'src/layouts/Base.astro', pages: 1, hasFontTag: true }]);
  assert.deepEqual(state.other, [{ kind: 'loose-file', family: undefined, file: 'public/fonts/old.woff', movable: false, code: undefined, bytes: 200 }]);
  assert.equal(state.folder, 'src/assets/fonts');
});

test('a close name is suggested, a missing file is found, and code stops the checks that depend on it', () => {
  const root = project({
    'src/layouts/Base.astro': LAYOUT.replace('--font-clash', '--font-intr').replace('<Font cssVariable="--font-inter" />', '<Font cssVariable={name} />'),
  });
  fs.rmSync(path.join(root, 'src/assets/fonts/inter.woff2'));
  const state = read(testFontService({ port: plainFontPort }), root);
  const byCode = new Map(state.problems.map((problem) => [problem.code, problem]));
  assert.equal(byCode.get('tag-not-configured')?.suggestion, '--font-inter');
  assert.ok(byCode.has('tag-computed'));
  assert.equal(byCode.get('file-missing')?.subject, 'src/assets/fonts/inter.woff2');
  // With a tag built by code, no font can be called "not loaded on any page".
  assert.equal(byCode.has('no-tag'), false);
  const coded = read(
    testFontService({ port: plainFontPort }),
    project({ 'astro.config.mjs': "import { defineConfig } from 'astro/config';\nexport default defineConfig({ fonts: brand });\n" }),
  );
  assert.equal(coded.block, 'config-code');
  assert.deepEqual(
    coded.problems.map((problem) => problem.code),
    ['config-code'],
  );
});

test('an Astro that was not tested, or none, is look-only', () => {
  const old = project({ 'node_modules/astro/package.json': '{ "version": "5.12.0" }' });
  const service = testFontService({ port: plainFontPort });
  assert.equal(read(service, old).block, 'untested-astro');
  const none = project();
  fs.rmSync(path.join(none, 'node_modules'), { recursive: true });
  const state = read(service, none);
  assert.equal(state.block, 'missing-astro');
  const before = contents(none);
  const request: FontSetupRequest = {
    revision: state.revision,
    family: 'Roboto',
    cssVariable: '--font-roboto',
    fallback: 'sans-serif',
    preload: false,
    head: undefined,
    source: { kind: 'online', provider: 'google', weights: [400], italic: false, subsets: ['latin'] },
  };
  assert.equal(code(service.setUp(none, request, ALL)), 'blocked');
  assert.deepEqual(contents(none), before);
});

test('an upload repairs FontFamilyNotFound: files, config and tag written, then one undo takes them all back', async () => {
  const root = project({ 'src/layouts/Base.astro': LAYOUT.replace('    <Font cssVariable="--font-clash" />\n', '') });
  const service = testFontService({ port: plainFontPort });
  const before = contents(root);
  const inspection = parseFontInspection(
    JSON.parse(
      JSON.stringify(
        value(
          await service.inspect(
            root,
            {
              paths: [
                chosen(root, 'Clash-Regular.woff2', woff2({ family: 'Clash Display', weight: 400 })),
                chosen(root, 'Clash-Italic.ttf', sfnt({ family: 'Clash Display', weight: 400, italic: true })),
                chosen(root, 'notes.woff2', Buffer.from('these are not the fonts you are looking for')),
                chosen(root, 'Inter-copy.woff2', fs.readFileSync(path.join(root, 'src/assets/fonts/inter.woff2'))),
              ],
              projectFiles: [],
            },
            ALL,
          ),
        ),
      ),
    ),
  );
  const [regular, italic, notes, copy] = inspection.files;
  assert.ok(regular?.kind === 'ready' && italic?.kind === 'ready' && copy?.kind === 'ready');
  assert.equal(regular.family, 'Clash Display');
  assert.equal(italic.style, 'italic');
  assert.deepEqual(notes, { kind: 'refused', name: 'notes.woff2', reason: 'not-font' });
  assert.equal(copy.existing, 'src/assets/fonts/inter.woff2', 'identical bytes are recognised as already added');
  const state = read(service, root);
  const request: FontSetupRequest = {
    revision: state.revision,
    family: 'Clash Display',
    cssVariable: '--font-clash',
    fallback: 'sans-serif',
    preload: true,
    head: 'src/layouts/Base.astro',
    source: {
      kind: 'upload',
      faces: [
        { token: regular.token, weight: '400', style: 'normal' },
        { token: italic.token, weight: '400', style: 'italic' },
      ],
    },
  };
  const plan = value(service.preview(root, request, ALL));
  assert.deepEqual(
    plan.changes.map((change) => `${change.kind} ${change.file}`),
    [
      'add-file src/assets/fonts/clash-display-400.woff2',
      'add-file src/assets/fonts/clash-display-400-italic.ttf',
      'edit-config astro.config.mjs',
      'edit-head src/layouts/Base.astro',
    ],
  );
  assert.deepEqual(contents(root), before, 'a preview writes nothing');
  const changed = parseFontsChanged(JSON.parse(JSON.stringify(value(service.setUp(root, request, ALL)))));
  assert.ok(changed.undo !== undefined);
  assert.equal(
    changed.state.problems.some((problem) => problem.code === 'tag-not-configured'),
    false,
  );
  const config = fs.readFileSync(path.join(root, 'astro.config.mjs'), 'utf8');
  assert.ok(config.startsWith(CONFIG.slice(0, CONFIG.indexOf('  ],'))), 'the existing entry is untouched');
  assert.ok(config.includes("src: ['./src/assets/fonts/clash-display-400-italic.ttf']"), 'the italic file is a variant of its own');
  const layout = fs.readFileSync(path.join(root, 'src/layouts/Base.astro'), 'utf8');
  assert.equal(
    layout,
    LAYOUT.replace('    <Font cssVariable="--font-clash" />\n', '    <Font cssVariable="--font-clash" preload={[{ weight: 400, style: \'normal\' }]} />\n'),
  );
  assert.ok(fs.readFileSync(path.join(root, 'src/assets/fonts/clash-display-400.woff2')).equals(woff2({ family: 'Clash Display', weight: 400 })));

  value(service.revert(root, { token: changed.undo, direction: 'undo' }, ALL));
  assert.deepEqual(contents(root), before, 'undo restores every byte and removes the new files');
  value(service.revert(root, { token: changed.undo, direction: 'redo' }, ALL));
  assert.equal(fs.readFileSync(path.join(root, 'src/layouts/Base.astro'), 'utf8').includes('--font-clash" preload'), true);
});

test('an online font writes its entry and tag, and an identical upload reuses the file already there', async () => {
  const root = project();
  const service = testFontService({ port: plainFontPort });
  let state = read(service, root);
  const online: FontSetupRequest = {
    revision: state.revision,
    family: 'Roboto Slab',
    cssVariable: '--font-roboto-slab',
    fallback: 'serif',
    preload: false,
    head: 'src/layouts/Base.astro',
    source: { kind: 'online', provider: 'fontsource', weights: [700, 400], italic: true, subsets: ['latin', 'cyrillic'] },
  };
  state = value(service.setUp(root, online, ALL)).state;
  const config = fs.readFileSync(path.join(root, 'astro.config.mjs'), 'utf8');
  assert.match(
    config,
    /provider: fontProviders\.fontsource\(\),\n {6}weights: \[400, 700\],\n {6}styles: \['normal', 'italic'\],\n {6}subsets: \['latin', 'cyrillic'\],\n {6}fallbacks: \['serif'\],/,
  );
  const family = state.families.find((each) => each.kind === 'family' && each.cssVariable === '--font-roboto-slab');
  assert.ok(family?.kind === 'family' && family.provider === 'fontsource');
  const copy = value(
    await service.inspect(
      root,
      { paths: [chosen(root, 'again.woff2', fs.readFileSync(path.join(root, 'src/assets/fonts/inter.woff2')))], projectFiles: [] },
      ALL,
    ),
  ).files[0];
  assert.ok(copy?.kind === 'ready');
  const plan = value(
    service.preview(
      root,
      {
        ...online,
        revision: state.revision,
        family: 'Inter Two',
        cssVariable: '--font-inter-two',
        head: undefined,
        source: { kind: 'upload', faces: [{ token: copy.token, weight: '400', style: 'normal' }] },
      },
      ALL,
    ),
  );
  assert.deepEqual(
    plan.changes.map((change) => change.kind),
    ['edit-config'],
    'no file is copied twice',
  );
});

test('a stale revision, a taken variable, an unknown head or expired files are refused with nothing written', () => {
  const root = project();
  const service = testFontService({ port: plainFontPort });
  const state = read(service, root);
  const before = contents(root);
  const base: FontSetupRequest = {
    revision: state.revision,
    family: 'Roboto',
    cssVariable: '--font-roboto',
    fallback: 'sans-serif',
    preload: false,
    head: 'src/layouts/Base.astro',
    source: { kind: 'online', provider: 'google', weights: [400], italic: false, subsets: ['latin'] },
  };
  assert.equal(code(service.setUp(root, { ...base, cssVariable: '--font-inter' }, ALL)), 'variable-taken');
  assert.equal(code(service.setUp(root, { ...base, head: 'src/pages/index.astro' }, ALL)), 'invalid');
  assert.equal(
    code(service.setUp(root, { ...base, source: { kind: 'upload', faces: [{ token: state.revision, weight: '400', style: 'normal' }] } }, ALL)),
    'staged-gone',
  );
  fs.appendFileSync(path.join(root, 'src/styles/global.css'), '\n/* edited elsewhere */\n');
  const edited = contents(root);
  assert.equal(code(service.setUp(root, base, ALL)), 'changed');
  assert.deepEqual(contents(root), edited);
  assert.notDeepEqual(edited, before);
});

test('a head the tag has no safe place in is refused, and the config is left as it was', () => {
  const root = project({
    'src/components/Head.astro': '<title>Hi</title>\n<meta charset="utf-8">\n',
    'src/layouts/Base.astro': '<html><body><slot /></body></html>\n',
  });
  const service = testFontService({ port: plainFontPort });
  const state = read(service, root);
  assert.deepEqual(
    state.heads.map((head) => head.file),
    ['src/components/Head.astro'],
  );
  const shadowed = project({
    'src/layouts/Base.astro': '---\nimport Font from \'../components/Font.astro\';\n---\n<html><head><meta charset="utf-8" /></head></html>\n',
  });
  const shadowedState = read(service, shadowed);
  const before = contents(shadowed);
  const request: FontSetupRequest = {
    revision: shadowedState.revision,
    family: 'Roboto',
    cssVariable: '--font-roboto',
    fallback: 'sans-serif',
    preload: false,
    head: 'src/layouts/Base.astro',
    source: { kind: 'online', provider: 'google', weights: [400], italic: false, subsets: ['latin'] },
  };
  assert.equal(code(service.setUp(shadowed, request, ALL)), 'unusual-head');
  assert.deepEqual(contents(shadowed), before);
});

test('a step that fails part way puts back what it wrote, and an undo over an edited file is refused', async () => {
  const root = project();
  const before = contents(root);
  // The port fails the second text write (the head), after the font file and config are written.
  let texts = 0;
  const failing = (projectRoot: string): FontFilePort => {
    const plain = plainFontPort(projectRoot);
    return {
      ...plain,
      writeText: (file, previous, next) => {
        texts += 1;
        // Only the forward write of the head fails; writing anything back works.
        return texts === 2 ? { ok: false, error: 'filesystem' } : plain.writeText(file, previous, next);
      },
    };
  };
  const service = testFontService({ port: failing });
  const state = read(service, root);
  const upload = value(await service.inspect(root, { paths: [chosen(root, 'a.woff2', woff2({ family: 'A' }))], projectFiles: [] }, ALL)).files[0];
  assert.ok(upload?.kind === 'ready');
  const request: FontSetupRequest = {
    revision: state.revision,
    family: 'A',
    cssVariable: '--font-a',
    fallback: 'sans-serif',
    preload: false,
    head: 'src/layouts/Base.astro',
    source: { kind: 'upload', faces: [{ token: upload.token, weight: '400', style: 'normal' }] },
  };
  assert.equal(code(service.setUp(root, request, ALL)), 'filesystem');
  assert.deepEqual(contents(root), before, 'the font file and the config edit were put back');

  const working = testFontService({ port: plainFontPort });
  const again = value(await working.inspect(root, { paths: [chosen(root, 'b.woff2', woff2({ family: 'A' }))], projectFiles: [] }, ALL)).files[0];
  assert.ok(again?.kind === 'ready');
  const done = value(
    working.setUp(
      root,
      { ...request, revision: read(working, root).revision, source: { kind: 'upload', faces: [{ token: again.token, weight: '400', style: 'normal' }] } },
      ALL,
    ),
  );
  assert.ok(done.undo !== undefined);
  fs.appendFileSync(path.join(root, 'astro.config.mjs'), '// edited elsewhere\n');
  const edited = contents(root);
  assert.equal(code(working.revert(root, { token: done.undo, direction: 'undo' }, ALL)), 'changed');
  assert.deepEqual(contents(root), edited);
  assert.equal(code(working.revert(root, { token: 'not-a-step', direction: 'undo' }, ALL)), 'undo-gone');
});

test('collections and renamed files are refused one by one; size and number are no reason', async () => {
  const root = project();
  const service = testFontService({ port: plainFontPort });
  const large = chosen(root, 'huge.ttf', Buffer.concat([sfnt({ family: 'Huge' }), Buffer.alloc(21 * 1024 * 1024)]));
  const paths = [
    large,
    chosen(root, 'set.ttc', Buffer.concat([Buffer.from('ttcf'), Buffer.alloc(40)])),
    chosen(root, 'renamed.woff2', sfnt({ family: 'R' })),
    chosen(root, 'fine.otf', sfnt({ family: 'Fine', outlines: 'otf' })),
    chosen(root, 'fine-tt.otf', sfnt({ family: 'Fine' })),
  ];
  const files = value(await service.inspect(root, { paths, projectFiles: [] }, ALL)).files;
  assert.deepEqual(
    files.map((file) => (file.kind === 'refused' ? file.reason : file.format)),
    ['ttf', 'collection', 'mismatch', 'otf', 'ttf'],
  );
  const many = Array.from({ length: 120 }, (_, index) => chosen(root, `f${index}.ttf`, sfnt({ family: `F${index}` })));
  const batch = value(await service.inspect(root, { paths: many, projectFiles: [] }, ALL)).files;
  assert.equal(batch.filter((file) => file.kind === 'ready').length, 120);
});

test('without Fonts, Code and Assets permission the service looks but changes nothing', async () => {
  const root = project();
  const service = testFontService({ port: plainFontPort });
  const state = read(service, root);
  const before = contents(root);
  assert.equal(code(service.read(root, { fonts: false, code: true, assets: true })), 'needs-permission');
  assert.equal(code(await service.inspect(root, { paths: [], projectFiles: [] }, { fonts: true, code: true, assets: false })), 'needs-permission');
  const request: FontSetupRequest = {
    revision: state.revision,
    family: 'Roboto',
    cssVariable: '--font-roboto',
    fallback: 'sans-serif',
    preload: false,
    head: undefined,
    source: { kind: 'online', provider: 'google', weights: [400], italic: false, subsets: ['latin'] },
  };
  for (const caller of [
    { fonts: true, code: false, assets: true },
    { fonts: true, code: true, assets: false },
    { fonts: false, code: true, assets: true },
  ]) {
    assert.equal(code(service.preview(root, request, caller)), 'needs-permission');
    assert.equal(code(service.setUp(root, request, caller)), 'needs-permission');
  }
  const done = value(service.setUp(root, request, ALL));
  assert.ok(done.undo !== undefined);
  assert.equal(code(service.revert(root, { token: done.undo, direction: 'undo' }, { fonts: true, code: false, assets: true })), 'needs-permission');
  value(service.revert(root, { token: done.undo, direction: 'undo' }, ALL));
  assert.deepEqual(contents(root), before);
});

// Far past every number the Fonts screen once stopped at: 200 families, 64 files a family, 2,000 uses, 16 folders
// deep, a million characters a file and 64 files a change.
test('a large site is read whole, and a rename writes every file and one undo takes it back', () => {
  const familyCount = 260;
  const faceCount = 90;
  const sheetCount = 120;
  const usesPerSheet = 30;
  const face = (index: number): string => `{ weight: ${index + 1}, style: 'normal', src: ['./src/assets/fonts/inter.woff2'] }`;
  const family = (index: number): string =>
    `    { name: 'Family ${index}', cssVariable: '--font-f${index}', provider: fontProviders.local(), options: { variants: [${Array.from(
      { length: index === 0 ? faceCount : 1 },
      (_, at) => face(at),
    ).join(', ')}] } },`;
  const config = [
    "import { defineConfig, fontProviders } from 'astro/config';",
    'export default defineConfig({',
    '  fonts: [',
    ...Array.from({ length: familyCount }, (_, index) => family(index)),
    '  ],',
    '});',
    '',
  ].join('\n');
  const files: Record<string, string> = { 'astro.config.mjs': config };
  for (let sheet = 0; sheet < sheetCount; sheet += 1) {
    files[`src/styles/many/s${sheet}.css`] = Array.from({ length: usesPerSheet }, (_, at) => `.c${at} { font-family: var(--font-f0); }`).join('\n');
  }
  const deep = `src/${'deep/'.repeat(24)}end.css`;
  files[deep] = `/*${'x'.repeat(1_100_000)}*/\n.end { font-family: var(--font-f0); }\n`;
  const root = project(files);
  const service = testFontService({ port: plainFontPort });
  const state = read(service, root);
  assert.equal(state.families.length, familyCount);
  const first = state.families[0];
  assert.ok(first?.kind === 'family');
  assert.equal(first.faces.length, faceCount);
  assert.equal(first.uses.filter((use) => use.file.startsWith('src/styles/many/')).length, sheetCount * usesPerSheet);
  assert.ok(first.uses.some((use) => use.file === deep));
  const before = contents(root);
  const request = { kind: 'variable' as const, revision: state.revision, cssVariable: '--font-f0', to: '--font-renamed' };
  const plan = value(service.previewChange(root, request, ALL));
  assert.equal(plan.changes.length, sheetCount + 2, 'every sheet, the deep file and the config');
  const changed = value(service.change(root, request, ALL));
  for (const file of Object.keys(files).filter((name) => name.endsWith('.css'))) {
    const text = fs.readFileSync(path.join(root, file), 'utf8');
    assert.ok(!text.includes('var(--font-f0)'), file);
    assert.ok(text.includes('var(--font-renamed)'), file);
  }
  assert.ok(changed.undo !== undefined);
  value(service.revert(root, { token: changed.undo, direction: 'undo' }, ALL));
  assert.deepEqual(contents(root), before);
});
