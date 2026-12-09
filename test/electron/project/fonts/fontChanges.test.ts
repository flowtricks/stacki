// Goal: every change to a font already set up writes exactly what its review listed and one undo takes it all
// back — rename, a new CSS variable (config, tags and every var() of it), weights and styles (with the weights the site uses named), an uploaded font's files, replace
// (the CSS variable and every role stay connected), remove (config entry, `<Font>` tags, files only when asked and
// unshared), a role variable pointed at a font (only its value changes; shapes the editor cannot own are "Set in
// code"), several advanced settings reset as one step, a missing tag, and moving an older setup to Astro fonts with the original kept. A change refused
// (stale description, edited file, permission, a failing write) leaves the project as it was; a crash midway is
// found by the recovery journal and "Undo the unfinished change" puts every file back. Method: temporary projects
// built file by file (a stand-in installed Astro), driven through the service Desktop calls, with the whole folder
// compared before and after, a journal in a temporary folder, and file ports that fail or crash on chosen steps.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import test from 'node:test';
import { plainFontPort } from '#dist/electron/project/fonts/fontFiles.js';
import { fileJournal } from '#dist/electron/project/fonts/fontJournal.js';
import type { FontService } from '#dist/electron/project/fonts/fontService.js';
import type { FontFilePort } from '#dist/electron/project/fonts/fontStore.js';
import { parseFontPlan, parseFontsState } from '#dist/shared/properties/fonts/fontsReplies.js';
import type { FontChangeRequest } from '#dist/shared/properties/fonts/fontChanges.js';
import type { FontPlan, FontsResult, FontsState } from '#dist/shared/properties/fonts/fontsContract.js';
import { woff2 } from '../../../helpers/fontFiles.ts';
import { testFontService } from '../../../helpers/fontServiceHost.ts';
import { waitFor } from '../../../helpers/waitFor.js';

const ALL = { fonts: true, code: true, assets: true };

const CONFIG = [
  "import { defineConfig, fontProviders } from 'astro/config';",
  '',
  'export default defineConfig({',
  '  // Fonts the site loads.',
  '  fonts: [',
  '    {',
  "      name: 'Inter',",
  "      cssVariable: '--font-inter',",
  '      provider: fontProviders.local(),',
  '      options: {',
  '        variants: [',
  "          { weight: 400, style: 'normal', src: ['./src/assets/fonts/inter-400.woff2'] },",
  "          { weight: 700, style: 'normal', src: ['./src/assets/fonts/inter-700.woff2'] },",
  '        ],',
  '      },',
  "      fallbacks: ['sans-serif'],",
  '    },',
  '    {',
  "      name: 'Fraunces',",
  "      cssVariable: '--font-fraunces',",
  '      provider: fontProviders.google(),',
  '      weights: [400, 700],',
  "      styles: ['normal', 'italic'],",
  "      subsets: ['latin'],",
  "      fallbacks: ['serif'],",
  '    },',
  '  ],',
  '});',
  '',
].join('\n');

const HEAD = [
  '---',
  "import { Font } from 'astro:assets';",
  '---',
  '<meta charset="utf-8" />',
  '<Font cssVariable="--font-inter" preload />',
  '<Font cssVariable="--font-fraunces" />',
  '',
].join('\n');

const CSS = [
  ':root {',
  '  --primary-family: var(--font-inter), sans-serif;',
  '  --heading-family: "Fraunces", Georgia, serif;',
  '}',
  'body { font-family: var(--primary-family); }',
  'h1 { font-family: var(--heading-family); font-weight: 700; }',
  'em { font-style: italic; }',
  '.footer { font-family: inherit; }',
  '',
].join('\n');

function project(files: Readonly<Record<string, string | Buffer>> = {}): string {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-font-changes-')));
  const all: Record<string, string | Buffer> = {
    'package.json': '{ "dependencies": { "astro": "^7" } }\n',
    'node_modules/astro/package.json': '{ "name": "astro", "version": "7.4.13" }\n',
    'astro.config.mjs': CONFIG,
    'src/assets/fonts/inter-400.woff2': woff2({ family: 'Inter', weight: 400 }),
    'src/assets/fonts/inter-700.woff2': woff2({ family: 'Inter', weight: 700 }),
    'src/components/BaseHead.astro': HEAD,
    'src/layouts/Base.astro':
      "---\nimport BaseHead from '../components/BaseHead.astro';\nimport '../styles/global.css';\n---\n<html><head><BaseHead /></head><body><slot /></body></html>\n",
    'src/pages/index.astro': "---\nimport Base from '../layouts/Base.astro';\n---\n<Base><h1>Hi <strong>there</strong></h1></Base>\n",
    'src/styles/global.css': CSS,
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

function text(root: string, file: string): string {
  return fs.readFileSync(path.join(root, file), 'utf8');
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
  return parseFontsState(JSON.parse(JSON.stringify(value(service.read(root, ALL)))));
}

function journalFolder(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-font-journal-'));
}

/** Previews, then makes the change; the review must list exactly the files the change then writes. */
function change(service: FontService, root: string, request: FontChangeRequest): { readonly plan: FontPlan; readonly undo: string } {
  const plan = parseFontPlan(JSON.parse(JSON.stringify(value(service.previewChange(root, request, ALL)))));
  const before = contents(root);
  const changed = value(service.change(root, request, ALL));
  const after = contents(root);
  const touched = [...new Set([...Object.keys(before), ...Object.keys(after)])].filter((file) => before[file] !== after[file]).sort();
  assert.deepEqual(touched, [...new Set(plan.changes.map((each) => each.file))].sort(), 'the review lists every file the change writes');
  assert.ok(changed.undo !== undefined);
  return { plan, undo: changed.undo };
}

function undoes(service: FontService, root: string, undo: string, before: Readonly<Record<string, string>>): void {
  value(service.revert(root, { token: undo, direction: 'undo' }, ALL));
  assert.deepEqual(contents(root), before, 'one undo puts every byte back');
}

test('rename changes only the uploaded family’s name; an online family keeps its name', () => {
  const root = project();
  const service = testFontService({ port: plainFontPort });
  const state = read(service, root);
  const before = contents(root);
  const { undo } = change(service, root, { kind: 'rename', revision: state.revision, cssVariable: '--font-inter', family: 'Brand Sans' });
  assert.equal(text(root, 'astro.config.mjs'), CONFIG.replace("name: 'Inter'", "name: 'Brand Sans'"));
  undoes(service, root, undo, before);
  assert.equal(
    code(service.previewChange(root, { kind: 'rename', revision: state.revision, cssVariable: '--font-fraunces', family: 'Other' }, ALL)),
    'invalid',
  );
});

test('a new font variable renames the config entry, its <Font> tags and every var() of it, and one undo puts it back', () => {
  const card = [
    '---',
    '---',
    '<p class="lead">Hi</p>',
    '<p style="font-family: var(--font-inter-display)">Other font, longer name</p>',
    '<style>',
    '  .lead { font: 400 1rem/1.4 var( --font-inter ), sans-serif; }',
    '  /* --font-inter in a comment is prose, not a reference */',
    '</style>',
    '',
  ].join('\n');
  const root = project({ 'src/components/Card.astro': card });
  const service = testFontService({ port: plainFontPort });
  const state = read(service, root);
  const before = contents(root);
  const { plan, undo } = change(service, root, { kind: 'variable', revision: state.revision, cssVariable: '--font-inter', to: '--font-brand' });
  assert.deepEqual(
    plan.changes.map((each) => [each.kind, each.file]),
    [
      ['edit-config', 'astro.config.mjs'],
      ['edit-head', 'src/components/BaseHead.astro'],
      ['edit-css', 'src/components/Card.astro'],
      ['edit-css', 'src/styles/global.css'],
    ],
    'the review lists the config and every file that names the variable',
  );
  assert.equal(text(root, 'astro.config.mjs'), CONFIG.replace("cssVariable: '--font-inter'", "cssVariable: '--font-brand'"));
  assert.equal(text(root, 'src/components/BaseHead.astro'), HEAD.replace('cssVariable="--font-inter"', 'cssVariable="--font-brand"'));
  assert.equal(text(root, 'src/styles/global.css'), CSS.replace('var(--font-inter)', 'var(--font-brand)'), 'only the reference changes');
  assert.equal(
    text(root, 'src/components/Card.astro'),
    card.replace('var( --font-inter )', 'var( --font-brand )'),
    'a longer name and a comment stay as written; the spacing inside var() is kept',
  );
  const after = read(service, root);
  const renamed = after.families.find((family) => family.kind === 'family' && family.cssVariable === '--font-brand');
  assert.ok(renamed !== undefined && renamed.kind === 'family');
  assert.deepEqual(renamed.roles, ['--primary-family'], 'the role still points at the renamed font');
  undoes(service, root, undo, before);
});

test('a new font variable that is taken, malformed or unchanged is refused before anything is written', () => {
  const root = project();
  const service = testFontService({ port: plainFontPort });
  const state = read(service, root);
  const before = contents(root);
  for (const to of ['--font-fraunces', '--primary-family', '--heading-family']) {
    assert.equal(code(service.previewChange(root, { kind: 'variable', revision: state.revision, cssVariable: '--font-inter', to }, ALL)), 'variable-taken', to);
  }
  assert.deepEqual(contents(root), before, 'nothing was written');
});

test('weights and italic of an online font are written, naming the weights the site uses that would go', () => {
  const root = project();
  const service = testFontService({ port: plainFontPort });
  const state = read(service, root);
  assert.deepEqual(
    state.weightUses.find((use) => use.weight === 700),
    { weight: 700, uses: 2 },
    'one font-weight: 700 and one <strong>',
  );
  assert.equal(state.italicUses, 1);
  const before = contents(root);
  const { plan, undo } = change(service, root, {
    kind: 'styles',
    revision: state.revision,
    cssVariable: '--font-fraunces',
    weights: [300, 400],
    italic: false,
  });
  assert.deepEqual(
    plan.notes.map((note) => [note.kind, note.subject, note.count]),
    [
      ['weight-in-use', '700', 2],
      ['italic-in-use', 'italic', 1],
    ],
  );
  assert.match(text(root, 'astro.config.mjs'), /weights: \[300, 400\],\n {6}styles: \['normal'\],/);
  undoes(service, root, undo, before);
});

test('an uploaded font’s files: one taken out (and deleted when asked), never the last one', () => {
  const root = project();
  const service = testFontService({ port: plainFontPort });
  const state = read(service, root);
  const before = contents(root);
  const { plan, undo } = change(service, root, {
    kind: 'faces',
    revision: state.revision,
    cssVariable: '--font-inter',
    add: [],
    remove: ['src/assets/fonts/inter-700.woff2'],
    deleteFiles: true,
  });
  assert.deepEqual(
    plan.changes.map((each) => [each.kind, each.file]),
    [
      ['edit-config', 'astro.config.mjs'],
      ['remove-file', 'src/assets/fonts/inter-700.woff2'],
    ],
  );
  assert.deepEqual(
    plan.notes.map((note) => note.kind),
    ['weight-in-use'],
  );
  assert.equal(fs.existsSync(path.join(root, 'src/assets/fonts/inter-700.woff2')), false);
  assert.doesNotMatch(text(root, 'astro.config.mjs'), /inter-700/);
  undoes(service, root, undo, before);
  const fresh = read(service, root);
  const one = change(service, root, {
    kind: 'faces',
    revision: fresh.revision,
    cssVariable: '--font-inter',
    add: [],
    remove: ['src/assets/fonts/inter-700.woff2'],
    deleteFiles: false,
  });
  assert.equal(fs.existsSync(path.join(root, 'src/assets/fonts/inter-700.woff2')), true, 'kept unless asked');
  assert.ok(one.undo.length > 0);
  const last = read(service, root);
  assert.equal(
    code(
      service.previewChange(
        root,
        { kind: 'faces', revision: last.revision, cssVariable: '--font-inter', add: [], remove: ['src/assets/fonts/inter-400.woff2'], deleteFiles: false },
        ALL,
      ),
    ),
    'last-weight',
  );
});

test('replace keeps the CSS variable, so tags and roles stay connected, and old files go only when asked', () => {
  const root = project();
  const service = testFontService({ port: plainFontPort });
  const state = read(service, root);
  const before = contents(root);
  const { plan, undo } = change(service, root, {
    kind: 'replace',
    revision: state.revision,
    cssVariable: '--font-inter',
    family: 'Geist',
    fallback: 'sans-serif',
    source: { kind: 'online', provider: 'fontsource', weights: [400, 700], italic: false, subsets: ['latin'] },
    deleteFiles: true,
  });
  assert.deepEqual(plan.changes.map((each) => each.kind).sort(), ['edit-config', 'remove-file', 'remove-file']);
  const config = text(root, 'astro.config.mjs');
  assert.match(config, /name: 'Geist',\n {6}cssVariable: '--font-inter',\n {6}provider: fontProviders\.fontsource\(\)/);
  assert.match(config, /name: 'Fraunces'/, 'the other family is untouched');
  assert.equal(text(root, 'src/components/BaseHead.astro'), HEAD, 'tags still name the same variable');
  assert.equal(text(root, 'src/styles/global.css'), CSS, 'roles still follow the variable');
  undoes(service, root, undo, before);
});

test('remove takes out the entry and its tags, lists the styles that still use it, and deletes unshared files when asked', () => {
  const root = project();
  const service = testFontService({ port: plainFontPort });
  const state = read(service, root);
  const before = contents(root);
  const { plan, undo } = change(service, root, { kind: 'remove', revision: state.revision, cssVariable: '--font-inter', deleteFiles: true });
  assert.deepEqual(
    plan.changes.map((each) => [each.kind, each.file]),
    [
      ['edit-config', 'astro.config.mjs'],
      ['edit-head', 'src/components/BaseHead.astro'],
      ['remove-file', 'src/assets/fonts/inter-400.woff2'],
      ['remove-file', 'src/assets/fonts/inter-700.woff2'],
    ],
  );
  assert.ok(plan.notes.some((note) => note.kind === 'css-use' && note.subject === '--primary-family'));
  assert.equal(text(root, 'src/components/BaseHead.astro'), HEAD.replace('<Font cssVariable="--font-inter" preload />\n', ''));
  const after = read(service, root);
  assert.deepEqual(
    after.families.map((family) => (family.kind === 'family' ? family.cssVariable : 'code')),
    ['--font-fraunces'],
  );
  undoes(service, root, undo, before);
});

test('a role is pointed at a font by its value alone; shapes the editor cannot own are Set in code', () => {
  const root = project();
  const service = testFontService({ port: plainFontPort });
  const state = read(service, root);
  const heading = state.roles.find((role) => role.variable === '--heading-family');
  assert.deepEqual(heading, { variable: '--heading-family', purpose: 'heading', file: 'src/styles/global.css', line: 3, target: undefined, editable: true });
  assert.equal(state.roles.find((role) => role.variable === '--primary-family')?.target, '--font-inter');
  const before = contents(root);
  const { plan, undo } = change(service, root, { kind: 'connect', revision: state.revision, role: '--heading-family', cssVariable: '--font-fraunces' });
  assert.deepEqual(
    plan.changes.map((each) => [each.kind, each.added, each.removed]),
    [['edit-css', '--heading-family: var(--font-fraunces), Georgia, serif;', '--heading-family: "Fraunces", Georgia, serif;']],
  );
  assert.equal(text(root, 'src/styles/global.css'), CSS.replace('"Fraunces", Georgia, serif', 'var(--font-fraunces), Georgia, serif'));
  undoes(service, root, undo, before);
  const themed = project({
    'src/styles/global.css': `${CSS}[data-theme="dark"] { --heading-family: "Other"; }\n:root { --code-font: var(--a) var(--b) !important; }\n`,
  });
  const themedState = read(service, themed);
  assert.equal(themedState.roles.find((role) => role.variable === '--heading-family')?.editable, false, 'declared in two places');
  assert.equal(
    code(service.previewChange(themed, { kind: 'connect', revision: themedState.revision, role: '--heading-family', cssVariable: '--font-inter' }, ALL)),
    'set-in-code',
  );
  assert.equal(
    code(service.previewChange(themed, { kind: 'connect', revision: themedState.revision, role: '--code-font', cssVariable: '--font-inter' }, ALL)),
    'set-in-code',
  );
});

test('a group reset takes several advanced settings out in one review and one undo step', () => {
  const root = project();
  const service = testFontService({ port: plainFontPort });
  const state = read(service, root);
  const before = contents(root);
  const { plan, undo } = change(service, root, {
    kind: 'advanced',
    revision: state.revision,
    cssVariable: '--font-fraunces',
    edit: { key: 'subsets', value: undefined },
    also: [{ key: 'fallbacks', value: undefined }],
  });
  assert.deepEqual(
    plan.changes.map((each) => [each.kind, each.file]),
    [['edit-config', 'astro.config.mjs']],
    'both settings are one change of the config',
  );
  const written = text(root, 'astro.config.mjs');
  assert.doesNotMatch(written, /subsets: \['latin'\]/);
  assert.doesNotMatch(written, /fallbacks: \['serif'\]/);
  assert.match(written, /fallbacks: \['sans-serif'\]/, 'the other font keeps its own settings');
  undoes(service, root, undo, before);
  // A key the provider does not take, anywhere in the step, refuses the whole step.
  const fresh = read(service, root);
  assert.equal(
    code(
      service.previewChange(
        root,
        {
          kind: 'advanced',
          revision: fresh.revision,
          cssVariable: '--font-inter',
          edit: { key: 'fallbacks', value: undefined },
          also: [{ key: 'subsets', value: undefined }],
        },
        ALL,
      ),
    ),
    'invalid',
  );
  assert.deepEqual(contents(root), before);
});

test('a configured font no page loads gets its tag in the chosen head', () => {
  const root = project({ 'src/components/BaseHead.astro': HEAD.replace('<Font cssVariable="--font-fraunces" />\n', '') });
  const service = testFontService({ port: plainFontPort });
  const state = read(service, root);
  assert.ok(state.problems.some((problem) => problem.code === 'no-tag' && problem.subject === '--font-fraunces'));
  const before = contents(root);
  const { undo } = change(service, root, { kind: 'tag', revision: state.revision, cssVariable: '--font-fraunces', head: 'src/components/BaseHead.astro' });
  assert.match(text(root, 'src/components/BaseHead.astro'), /<Font cssVariable="--font-inter" preload \/>\n<Font cssVariable="--font-fraunces" \/>/);
  undoes(service, root, undo, before);
});

const OLD_CSS = [
  '@font-face { font-family: "Old Grotesk"; src: url("/fonts/old.woff2") format("woff2"), url("/fonts/old.woff") format("woff"); font-weight: 400; }',
  '@font-face { font-family: "Old Grotesk"; src: url("/fonts/old-bold.woff2") format("woff2"); font-weight: bold; }',
  ':root { --body-font: "Old Grotesk", sans-serif; }',
  'body { font-family: var(--body-font); }',
  '',
].join('\n');

test('Move to Astro fonts sets up a hand-written @font-face family, copies public files, and keeps the original', () => {
  const root = project({
    'astro.config.mjs': "import { defineConfig } from 'astro/config';\n\nexport default defineConfig({});\n",
    'src/styles/global.css': OLD_CSS,
    'public/fonts/old.woff2': woff2({ family: 'Old Grotesk' }),
    'public/fonts/old-bold.woff2': woff2({ family: 'Old Grotesk', weight: 700 }),
  });
  const service = testFontService({ port: plainFontPort });
  const state = read(service, root);
  const setup = state.other.find((each) => each.kind === 'font-face');
  assert.deepEqual(setup, { kind: 'font-face', family: 'Old Grotesk', file: 'src/styles/global.css', movable: true, code: setup?.code, bytes: undefined });
  assert.match(setup?.code ?? '', /^@font-face \{ font-family: "Old Grotesk"/);
  const before = contents(root);
  const { plan, undo } = change(service, root, {
    kind: 'migrate',
    revision: state.revision,
    setup: { kind: 'font-face', file: 'src/styles/global.css', family: 'Old Grotesk' },
    head: 'src/components/BaseHead.astro',
    connectRoles: true,
  });
  assert.deepEqual(
    plan.changes.map((each) => [each.kind, each.file]),
    [
      ['add-file', 'src/assets/fonts/old.woff2'],
      ['add-file', 'src/assets/fonts/old-bold.woff2'],
      ['edit-config', 'astro.config.mjs'],
      ['edit-head', 'src/components/BaseHead.astro'],
      ['edit-css', 'src/styles/global.css'],
    ],
  );
  assert.deepEqual(
    plan.notes.map((note) => note.kind),
    ['old-setup-stays'],
  );
  assert.equal(fs.existsSync(path.join(root, 'public/fonts/old.woff2')), true, 'the original files stay');
  assert.match(text(root, 'src/styles/global.css'), /@font-face \{ font-family: "Old Grotesk"/, 'the original rules stay');
  assert.match(text(root, 'src/styles/global.css'), /--body-font: var\(--font-old-grotesk\), sans-serif;/);
  const moved = read(service, root);
  const family = moved.families[0];
  assert.ok(family?.kind === 'family');
  assert.deepEqual(
    family.faces.map((face) => [face.file, face.weight]),
    [
      ['src/assets/fonts/old.woff2', '400'],
      ['src/assets/fonts/old-bold.woff2', '700'],
    ],
  );
  undoes(service, root, undo, before);
});

test('Move to Astro fonts reads a Google link’s weights and a Fontsource import’s, and refuses what it cannot read', () => {
  const head = HEAD.replace(
    '<meta charset="utf-8" />',
    '<meta charset="utf-8" />\n<link href="https://fonts.googleapis.com/css2?family=DM+Mono:ital,wght@0,400;0,500;1,400&family=Instrument+Sans&display=swap" rel="stylesheet" />',
  );
  const root = project({
    'astro.config.mjs': "import { defineConfig } from 'astro/config';\n\nexport default defineConfig({});\n",
    'src/components/BaseHead.astro': head.replace(/<Font[^\n]*\n/g, ''),
    'src/styles/global.css': 'body { font-family: "DM Mono"; }\n',
    'src/layouts/Base.astro':
      "---\nimport BaseHead from '../components/BaseHead.astro';\nimport '@fontsource/fira-code/600.css';\nimport '@fontsource/fira-code';\n---\n<html><head><BaseHead /></head><body><slot /></body></html>\n",
  });
  const service = testFontService({ port: plainFontPort });
  const state = read(service, root);
  assert.deepEqual(
    state.other.filter((each) => each.kind !== 'loose-file').map((each) => [each.kind, each.family, each.movable]),
    [
      ['google-link', 'DM Mono', true],
      ['google-link', 'Instrument Sans', true],
      ['fontsource-package', 'Fira Code', true],
    ],
  );
  assert.equal(state.problems.filter((problem) => problem.code === 'name-not-loaded').length, 0, 'a family a link loads is not missing');
  change(service, root, {
    kind: 'migrate',
    revision: state.revision,
    setup: { kind: 'google-link', file: 'src/components/BaseHead.astro', family: 'DM Mono' },
    head: undefined,
    connectRoles: false,
  });
  assert.match(
    text(root, 'astro.config.mjs'),
    /name: 'DM Mono',\n {6}cssVariable: '--font-dm-mono',\n {6}provider: fontProviders\.google\(\),\n {6}weights: \[400, 500\],\n {6}styles: \['normal', 'italic'\]/,
  );
  const next = read(service, root);
  change(service, root, {
    kind: 'migrate',
    revision: next.revision,
    setup: { kind: 'fontsource-package', file: 'src/layouts/Base.astro', family: 'Fira Code' },
    head: undefined,
    connectRoles: false,
  });
  assert.match(
    text(root, 'astro.config.mjs'),
    /name: 'Fira Code',\n {6}cssVariable: '--font-fira-code',\n {6}provider: fontProviders\.fontsource\(\),\n {6}weights: \[400, 600\]/,
  );
  const last = read(service, root);
  assert.equal(
    code(
      service.previewChange(
        root,
        {
          kind: 'migrate',
          revision: last.revision,
          setup: { kind: 'google-link', file: 'src/components/BaseHead.astro', family: 'DM Mono' },
          head: undefined,
          connectRoles: false,
        },
        ALL,
      ),
    ),
    'set-in-code',
    'a family already set up is not moved twice',
  );
});

test('a stale description, an edited file and a missing permission write nothing', () => {
  const root = project();
  const service = testFontService({ port: plainFontPort });
  const state = read(service, root);
  const before = contents(root);
  const request: FontChangeRequest = { kind: 'remove', revision: state.revision, cssVariable: '--font-inter', deleteFiles: true };
  assert.equal(code(service.change(root, request, { fonts: true, code: false, assets: true })), 'needs-permission');
  assert.equal(code(service.previewChange(root, request, { fonts: true, code: true, assets: false })), 'needs-permission');
  fs.appendFileSync(path.join(root, 'src/styles/global.css'), '/* edited elsewhere */\n');
  const edited = contents(root);
  assert.equal(code(service.change(root, request, ALL)), 'changed');
  assert.deepEqual(contents(root), edited);
  assert.notDeepEqual(edited, before);
});

/** A port over the plain one whose chosen write fails, or throws as a crash would. */
function faulty(root: string, fault: { readonly at: string; readonly how: 'fail' | 'crash' }): FontFilePort {
  const plain = plainFontPort(root);
  const hit = (file: string): void => {
    if (file === fault.at && fault.how === 'crash') {
      throw new Error('the app stopped here');
    }
  };
  return {
    ...plain,
    writeText: (file, before, after) => {
      hit(file);
      return file === fault.at ? { ok: false, error: 'filesystem' } : plain.writeText(file, before, after);
    },
    removeFile: (file, digest) => {
      hit(file);
      return file === fault.at ? { ok: false, error: 'filesystem' } : plain.removeFile(file, digest);
    },
  };
}

test('a write that fails part way puts back what was written, and leaves no journal', () => {
  const root = project();
  const journal = fileJournal(journalFolder());
  const service = testFontService({ port: () => faulty(root, { at: 'src/assets/fonts/inter-700.woff2', how: 'fail' }), journal });
  const state = read(service, root);
  const before = contents(root);
  assert.equal(code(service.change(root, { kind: 'remove', revision: state.revision, cssVariable: '--font-inter', deleteFiles: true }, ALL)), 'filesystem');
  assert.deepEqual(contents(root), before, 'the removal of the first file and the text edits were put back');
  assert.deepEqual(journal.read(root), { kind: 'none' });
});

test('a crash midway leaves a journal; the next visit offers to undo the unfinished change, which puts every file back', () => {
  const root = project();
  const folder = journalFolder();
  const crashing = testFontService({ port: () => faulty(root, { at: 'src/assets/fonts/inter-700.woff2', how: 'crash' }), journal: fileJournal(folder) });
  const state = read(crashing, root);
  const before = contents(root);
  assert.throws(() => crashing.change(root, { kind: 'remove', revision: state.revision, cssVariable: '--font-inter', deleteFiles: true }, ALL), /stopped here/);
  assert.notDeepEqual(contents(root), before, 'half written');
  // The app starts again: a new service with the same journal folder.
  const restarted = testFontService({ port: plainFontPort, journal: fileJournal(folder) });
  const found = read(restarted, root);
  assert.deepEqual(found.unfinished, [
    'astro.config.mjs',
    'src/components/BaseHead.astro',
    'src/assets/fonts/inter-400.woff2',
    'src/assets/fonts/inter-700.woff2',
  ]);
  value(restarted.recover(root, { action: 'undo' }, ALL));
  assert.deepEqual(contents(root), before, 'every byte is back, the deleted font file included');
  assert.equal(read(restarted, root).unfinished, undefined);
  assert.equal(code(restarted.recover(root, { action: 'undo' }, ALL)), 'nothing-to-recover');
});

test('recovery leaves a file edited since the crash alone, and Keep as it is forgets the change', () => {
  const root = project();
  const folder = journalFolder();
  const crashing = testFontService({ port: () => faulty(root, { at: 'src/components/BaseHead.astro', how: 'crash' }), journal: fileJournal(folder) });
  const state = read(crashing, root);
  assert.throws(() => crashing.change(root, { kind: 'remove', revision: state.revision, cssVariable: '--font-inter', deleteFiles: false }, ALL));
  fs.appendFileSync(path.join(root, 'astro.config.mjs'), '// edited after the crash\n');
  const edited = text(root, 'astro.config.mjs');
  const restarted = testFontService({ port: plainFontPort, journal: fileJournal(folder) });
  assert.equal(code(restarted.recover(root, { action: 'undo' }, ALL)), 'changed');
  assert.equal(text(root, 'astro.config.mjs'), edited, 'someone’s later edit is never overwritten');
  value(restarted.recover(root, { action: 'keep' }, ALL));
  assert.equal(read(restarted, root).unfinished, undefined);
});

/**
 * Makes the system refuse to delete any file in `folder`, while files stay readable, and returns the undo. macOS and
 * Linux refuse through the folder's mode. Windows ignores a folder's mode, so there another process holds every file
 * open for reading and lets others only read (FileShare.Read): the way Windows refuses to delete a file in use, as a
 * font viewer or a virus scanner holds it. Not an ACL deny entry: it held on one runner image and not on the next
 * (1.4.25, Check run 47370249586, where the probe was deleted), because an elevated runner's privileges can pass an
 * ACL, and no privilege passes another process's sharing mode.
 */
async function refuseDeletion(folder: string): Promise<() => Promise<void>> {
  if (process.platform === 'win32') {
    return holdFilesOpen(folder);
  }
  fs.chmodSync(folder, 0o555);
  return async () => fs.chmodSync(folder, 0o755);
}

// 1,200 polls of the waitFor helper's 50 ms: one minute.
const HOLDER_START_POLLS_MAX = 1_200;

/** Windows only: a PowerShell process opens each file in `folder` with share mode Read until its input ends. */
async function holdFilesOpen(folder: string): Promise<() => Promise<void>> {
  assert.equal(folder.includes("'"), false, 'the folder is quoted for PowerShell with single quotes');
  const script = [
    `$held = @(Get-ChildItem -LiteralPath '${folder}' -File | ForEach-Object { [System.IO.File]::Open($_.FullName, 'Open', 'Read', 'Read') })`,
    "[Console]::Out.WriteLine('held ' + $held.Count)",
    '[Console]::Out.Flush()',
    '[void][Console]::In.ReadLine()',
    '$held | ForEach-Object { $_.Dispose() }',
  ].join('; ');
  const holder = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { stdio: ['pipe', 'pipe', 'inherit'], windowsHide: true });
  const exited = once(holder, 'exit');
  let output = '';
  holder.stdout.on('data', (chunk: Buffer) => {
    output += chunk.toString('utf8');
  });
  const count = fs.readdirSync(folder).length;
  try {
    await waitFor({
      what: 'PowerShell holding the font files open',
      read: () => {
        assert.equal(holder.exitCode ?? undefined, undefined, `the holder ended early: ${output}`);
        return output;
      },
      until: (text: string) => text.includes(`held ${count}`),
      // A cold PowerShell start on a busy runner: under two seconds on most nights, but one night it had printed
      // nothing after ten (run 48083910039). A runaway guard, six times that, not a budget: the wait ends the moment
      // the files are held.
      pollCountMax: HOLDER_START_POLLS_MAX,
    });
  } catch (failure: unknown) {
    // The holder waits on its input for ever: left running, it kept the suite alive until the runner killed it at
    // 600 s, which hid this failure's message among the suite's late output.
    holder.kill();
    await exited;
    throw failure;
  }
  return async () => {
    holder.stdin.end('\n');
    await exited;
  };
}

test('a font file the system will not delete stops the change and nothing is left changed', async () => {
  const root = project({ 'src/assets/fonts/refusal-probe.txt': 'probe\n' });
  const folder = path.join(root, 'src/assets/fonts');
  const service = testFontService({ port: plainFontPort, journal: fileJournal(journalFolder()) });
  const state = read(service, root);
  const before = contents(root);
  const allow = await refuseDeletion(folder);
  try {
    // The system really refuses deletion and still lets the files be read, or this test proves nothing: a font that
    // cannot be read is kept by the plan, never deleted, and the change would succeed.
    assert.throws(() => fs.rmSync(path.join(folder, 'refusal-probe.txt')), /EPERM|EACCES|EBUSY/);
    assert.equal(fs.readFileSync(path.join(folder, 'refusal-probe.txt'), 'utf8'), 'probe\n', 'the probe stays readable');
    assert.ok(fs.readFileSync(path.join(folder, 'inter-400.woff2')).length > 0, 'the font stays readable');
    assert.equal(code(service.change(root, { kind: 'remove', revision: state.revision, cssVariable: '--font-inter', deleteFiles: true }, ALL)), 'filesystem');
  } finally {
    await allow();
  }
  assert.deepEqual(contents(root), before);
});
