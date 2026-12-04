// Goal: a font card is drawn in its own font from bytes the app checked, never from a remote stylesheet: an
// uploaded font's files are read from the project; an online font's from Astro's own downloaded copies
// (`.astro/fonts`), matched by the family name inside each file; from a Fontsource preview only when the person
// agreed to it; and otherwise the card says why it shows a plain "Aa". Method: temporary projects with fixture
// fonts, the service Desktop calls, and a stand-in online catalog that records what it was asked.
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import test from 'node:test';
import { err, ok } from '#dist/shared/core/result.js';
import { plainFontPort } from '#dist/electron/project/fonts/fontFiles.js';
import type { OnlineFonts } from '#dist/electron/project/fonts/fontOnline.js';
import { parseFontSample } from '#dist/shared/properties/fonts/fontChanges.js';
import { woff2 } from '../../../helpers/fontFiles.ts';
import { testFontService } from '../../../helpers/fontServiceHost.ts';

const ALL = { fonts: true, code: true, assets: true };
const CONFIG = [
  "import { defineConfig, fontProviders } from 'astro/config';",
  'export default defineConfig({',
  '  fonts: [',
  "    { name: 'Brand', cssVariable: '--font-brand', provider: fontProviders.local(), options: { variants: [{ weight: 400, style: 'normal', src: ['./src/assets/fonts/brand.woff2'] }, { weight: 700, style: 'normal', src: ['./src/assets/fonts/missing.woff2'] }] } },",
  "    { name: 'Fraunces', cssVariable: '--font-fraunces', provider: fontProviders.google(), weights: [400, 700], styles: ['normal'], subsets: ['latin'] },",
  "    { name: 'DM Mono', cssVariable: '--font-dm-mono', provider: fontProviders.google(), weights: [400], styles: ['normal'], subsets: ['latin'] },",
  '  ],',
  '});',
  '',
].join('\n');

function project(): string {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-font-samples-')));
  const files: Readonly<Record<string, string | Buffer>> = {
    'package.json': '{}\n',
    'node_modules/astro/package.json': '{ "version": "7.4.13" }\n',
    'astro.config.mjs': CONFIG,
    'src/assets/fonts/brand.woff2': woff2({ family: 'Brand' }),
    '.astro/fonts/a1b2c3.woff2': woff2({ family: 'Fraunces', weightRange: [100, 900] }),
    '.astro/fonts/d4e5f6.woff2': woff2({ family: 'Something Else' }),
    '.astro/fonts/notes.txt': 'not a font',
  };
  for (const [file, content] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), content);
  }
  return root;
}

function stubOnline(asked: string[]): OnlineFonts {
  return {
    catalog: () =>
      Promise.resolve(
        ok({
          fetchedMs: 1,
          families: [
            {
              id: 'dm-mono',
              family: 'DM Mono',
              subsets: ['latin'],
              weights: [300, 400, 500],
              styles: ['normal'],
              defaultSubset: 'latin',
              variable: false,
              category: 'monospace',
              google: true,
              preview: { kind: 'fontsource' },
              license: undefined,
            },
          ],
        }),
      ),
    variableAxes: () => Promise.resolve(err({ code: 'online-unreachable' })),
    preview: (request) => {
      assert.ok(request.kind === 'fontsource', 'A configured Google or Fontsource font is sampled from Fontsource');
      asked.push(`${request.id}-${request.subset}-${request.weight}-${request.style}`);
      return Promise.resolve(request.id === 'dm-mono' ? ok({ bytes: woff2({ family: 'DM Mono' }) }) : err({ code: 'not-found' }));
    },
  };
}

test('an uploaded font is drawn from its own files; a missing one is skipped', async () => {
  const root = project();
  const service = testFontService({ port: plainFontPort });
  const sample = await service.sample(root, { cssVariable: '--font-brand', online: false }, ALL);
  assert.ok(sample.ok);
  const parsed = parseFontSample(sample.value);
  assert.ok(parsed.kind === 'faces');
  assert.deepEqual(
    parsed.faces.map((face) => [face.weight, face.style, face.bytes.length > 12]),
    [['400', 'normal', true]],
  );
});

test('an online font is drawn from Astro’s downloaded copies, matched by the name inside the file', async () => {
  const root = project();
  const asked: string[] = [];
  const service = testFontService({ port: plainFontPort, online: stubOnline(asked) });
  const sample = await service.sample(root, { cssVariable: '--font-fraunces', online: false }, ALL);
  assert.ok(sample.ok && sample.value.kind === 'faces');
  assert.deepEqual(
    sample.value.faces.map((face) => face.weight),
    ['100 900'],
  );
  assert.deepEqual(asked, [], 'nothing was downloaded');
});

test('without the person’s agreement an online font that was never downloaded is a plain Aa; with it, a Fontsource preview', async () => {
  const root = project();
  const asked: string[] = [];
  const service = testFontService({ port: plainFontPort, online: stubOnline(asked) });
  assert.deepEqual(await service.sample(root, { cssVariable: '--font-dm-mono', online: false }, ALL), {
    ok: true,
    value: { kind: 'missing', reason: 'online-off' },
  });
  assert.deepEqual(asked, []);
  const sample = await service.sample(root, { cssVariable: '--font-dm-mono', online: true }, ALL);
  assert.ok(sample.ok && sample.value.kind === 'faces');
  assert.deepEqual(asked, ['dm-mono-latin-400-normal']);
  assert.equal((await service.sample(root, { cssVariable: '--font-nothing', online: true }, ALL)).ok, false);
});
