// Goal: every advanced setting Stacki writes is one Astro accepts. Each key is set (and then removed) on the
// owner's config shape through the same service Desktop calls (plan, Review changes, one undo step), and the
// written config is loaded and every entry checked by the installed Astro's own FontFamilySchema. A setting
// written as code is refused through the service too, and the file is left as it was.
// Method: a small Astro site under the OS temp directory, its node_modules linked to Studio's Astro
// (studio/node_modules, 7.4.13). Loading the config runs only its own module: fontProviders.google() makes an
// object and fetches nothing, so no test contacts Google. Without that Astro installed the suite says so and skips.
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { plainFontPort } from '#dist/electron/project/fonts/fontFiles.js';
import type { AdvancedEdit } from '#dist/shared/properties/fonts/fontAdvanced.js';
import { testFontService } from '../../../helpers/fontServiceHost.ts';
import { linkStudioModules } from '../../../helpers/linkedStudioModules.ts';

const ASTRO = path.resolve('studio/node_modules/astro');
const ALL = { fonts: true, code: true, assets: true };

const CONFIG = `import { defineConfig, fontProviders } from 'astro/config';

export default defineConfig({
  fonts: [
    // The display face.
    {
      name: 'Fraunces',
      cssVariable: '--font-fraunces',
      provider: fontProviders.google(),
      weights: ["300 700"],
      styles: ["normal", "italic"],
      subsets: ["latin"],
      fallbacks: ["Georgia", "serif"],
      options: { experimental: { variableAxis: { opsz: [[9, 144]], SOFT: [[0, 100]], WONK: [[0, 1]] } } },
    },
    {
      name: 'Inter',
      cssVariable: '--font-inter',
      provider: fontProviders.fontsource(),
      featureSettings: FEATURES,
    },
  ],
});
`;

const SITE: Readonly<Record<string, string>> = {
  'package.json': '{ "name": "fonts-advanced", "type": "module", "private": true }\n',
  // The computed setting's value, declared where Astro would read it.
  'astro.config.mjs': CONFIG.replace(
    "import { defineConfig, fontProviders } from 'astro/config';\n",
    "import { defineConfig, fontProviders } from 'astro/config';\n\nconst FEATURES = '\"liga\" 1';\n",
  ),
  'src/layouts/Base.astro':
    '---\nimport { Font } from \'astro:assets\';\n---\n<html lang="en">\n  <head>\n    <Font cssVariable="--font-fraunces" />\n    <Font cssVariable="--font-inter" />\n  </head>\n  <body><slot /></body>\n</html>\n',
  'src/pages/index.astro': "---\nimport Base from '../layouts/Base.astro';\n---\n<Base><h1>Hello</h1></Base>\n",
};

const EDITS: readonly AdvancedEdit[] = [
  { key: 'fallbacks', value: ['Iowan Old Style', 'Georgia', 'serif'] },
  { key: 'fallbacks', value: [] },
  { key: 'optimizedFallbacks', value: false },
  { key: 'display', value: 'optional' },
  { key: 'subsets', value: ['latin', 'latin-ext', 'vietnamese'] },
  { key: 'formats', value: ['woff2', 'woff'] },
  { key: 'unicodeRange', value: ['U+0000-00FF', 'U+0131', 'U+4??'] },
  { key: 'featureSettings', value: '"liga" 1, "ss01" 1' },
  { key: 'variationSettings', value: '"SOFT" 50, "WONK" 1' },
  { key: 'stretch', value: '75% 125%' },
  {
    key: 'variableAxis',
    value: [
      { tag: 'opsz', min: 9, max: 72 },
      { tag: 'wght', min: 400, max: 400 },
    ],
  },
];

let imports = 0;

/** Every entry of the written config, checked by Astro's own schema. */
async function checkedBySchema(project: string): Promise<readonly unknown[]> {
  imports += 1;
  const loaded: unknown = await import(`${pathToFileURL(path.join(project, 'astro.config.mjs')).href}?v=${imports}`);
  const schema: unknown = await import(pathToFileURL(path.join(ASTRO, 'dist/assets/fonts/config.js')).href);
  assert.ok(typeof loaded === 'object' && loaded !== null && 'default' in loaded);
  assert.ok(typeof schema === 'object' && schema !== null && 'FontFamilySchema' in schema);
  const config = loaded.default;
  const family = schema.FontFamilySchema;
  assert.ok(typeof config === 'object' && config !== null && 'fonts' in config && Array.isArray(config.fonts));
  assert.ok(typeof family === 'object' && family !== null && 'safeParse' in family && typeof family.safeParse === 'function');
  const entries: readonly unknown[] = config.fonts;
  for (const entry of entries) {
    const parsed: unknown = Reflect.apply(family.safeParse, family, [entry]);
    assert.ok(typeof parsed === 'object' && parsed !== null && 'success' in parsed && parsed.success === true, JSON.stringify(parsed));
  }
  return entries;
}

function fraunces(entries: readonly unknown[]): Readonly<Record<string, unknown>> {
  const entry = entries[0];
  assert.ok(typeof entry === 'object' && entry !== null);
  return Object.fromEntries(Object.entries(entry));
}

test('each advanced setting Stacki writes passes Astro’s own font schema, set and removed', async (context) => {
  if (!fs.existsSync(path.join(ASTRO, 'package.json'))) {
    context.skip('Astro is not installed in studio/node_modules');
    return;
  }
  const parent = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-fonts-advanced-')));
  context.after(() => fs.rmSync(parent, { recursive: true, force: true }));
  const project = path.join(parent, 'site');
  for (const [file, text] of Object.entries(SITE)) {
    fs.mkdirSync(path.dirname(path.join(project, file)), { recursive: true });
    fs.writeFileSync(path.join(project, file), text);
  }
  linkStudioModules(path.join(project, 'node_modules'));
  const service = testFontService({ port: plainFontPort });
  const change = (edit: AdvancedEdit, cssVariable = '--font-fraunces') => {
    const state = service.read(project, ALL);
    assert.ok(state.ok);
    return service.change(project, { kind: 'advanced', revision: state.value.revision, cssVariable, edit }, ALL);
  };
  await checkedBySchema(project);

  for (const edit of EDITS) {
    const written = change(edit);
    assert.ok(written.ok, `${edit.key}: ${written.ok ? '' : written.error.code}`);
    const family = written.value.state.families.find((each) => each.kind === 'family' && each.cssVariable === '--font-fraunces');
    assert.ok(family?.kind === 'family');
    assert.deepEqual(family.advanced[edit.key], { kind: 'value', value: edit.value }, edit.key);
    const entry = fraunces(await checkedBySchema(project));
    if (edit.key === 'variableAxis') {
      assert.deepEqual(entry['options'], { experimental: { variableAxis: { opsz: [[9, 72]], wght: [400] } } });
    } else {
      assert.deepEqual(entry[edit.key], edit.value, edit.key);
    }
  }
  for (const key of ['display', 'formats', 'unicodeRange', 'variableAxis', 'fallbacks'] as const) {
    const removed = change({ key, value: undefined });
    assert.ok(removed.ok, `${key}: ${removed.ok ? '' : removed.error.code}`);
    const entry = fraunces(await checkedBySchema(project));
    assert.equal(key === 'variableAxis' ? entry['options'] : entry[key], undefined, key);
  }
  const text = fs.readFileSync(path.join(project, 'astro.config.mjs'), 'utf8');
  assert.ok(text.includes('// The display face.'), 'the comment is kept');
  // The computed setting is refused, not rewritten; the provider's own keys are the only ones offered.
  const computed = change({ key: 'featureSettings', value: '"kern" 1' }, '--font-inter');
  assert.ok(!computed.ok && computed.error.code === 'set-in-code');
  const notOffered = change({ key: 'variableAxis', value: [{ tag: 'wght', min: 100, max: 900 }] }, '--font-inter');
  assert.ok(!notOffered.ok && notOffered.error.code === 'invalid');
  assert.equal(fs.readFileSync(path.join(project, 'astro.config.mjs'), 'utf8'), text);
});
