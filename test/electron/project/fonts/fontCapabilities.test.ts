// Goal: what a configured font supports is read from the evidence at hand and nothing more: a static uploaded font
// has no axes; a variable one has exactly its own axes (wght, wdth, opsz) with their real ranges and defaults; a font
// file's OpenType features and mapped characters are read from its GSUB and cmap; an online family's character sets
// come from the provider's list the person agreed to download, and a variable family's axes from Fontsource's
// description; and with no file and no agreed list (offline, or a provider with no list) every part stays unknown,
// never "none". Hostile tables are refused as damaged. Method: temporary projects with synthetic font files
// (test/helpers/fontFiles.ts), the service Desktop calls, and a stand-in online catalog serving the recorded
// Bunny list and a recorded Fontsource axes reply; nothing reaches the network.
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import test from 'node:test';
import { err, ok } from '#dist/shared/core/result.js';
import { plainFontPort } from '#dist/electron/project/fonts/fontFiles.js';
import { readFontMetadata } from '#dist/electron/project/fonts/fontMetadata.js';
import type { OnlineFonts } from '#dist/electron/project/fonts/fontOnline.js';
import { mappedIn, parseFontCapabilities, parseFontsourceAxes } from '#dist/shared/properties/fonts/fontCapabilities.js';
import { parseBunnyCatalog } from '#dist/shared/properties/fonts/fontProviderCatalogs.js';
import { sfnt, woff2 } from '../../../helpers/fontFiles.ts';
import { testFontService } from '../../../helpers/fontServiceHost.ts';

const ALL = { fonts: true, code: true, assets: true };
const VARIABLE = [
  { tag: 'wght', min: 100, default: 400, max: 900 },
  { tag: 'wdth', min: 75, default: 100, max: 125 },
  { tag: 'opsz', min: 8, default: 14, max: 144 },
] as const;

function variant(name: string, file: string): string {
  return `{ name: '${name}', cssVariable: '--font-${name.toLowerCase()}', provider: fontProviders.local(), options: { variants: [{ weight: 400, style: 'normal', src: ['./src/assets/fonts/${file}'] }] } }`;
}

const CONFIG = [
  "import { defineConfig, fontProviders } from 'astro/config';",
  'export default defineConfig({',
  '  fonts: [',
  `    ${variant('Static', 'static.woff2')},`,
  `    ${variant('Flex', 'flex.ttf')},`,
  "    { name: 'Inter', cssVariable: '--font-inter', provider: fontProviders.bunny(), weights: [400], styles: ['normal'], subsets: ['latin'] },",
  "    { name: 'Lobster', cssVariable: '--font-lobster', provider: fontProviders.bunny(), weights: [400], styles: ['normal'], subsets: ['latin'] },",
  "    { name: 'Proxima Nova', cssVariable: '--font-proxima', provider: fontProviders.adobe({ id: 'nfx3ygt' }), weights: [400] },",
  '  ],',
  '});',
  '',
].join('\n');

function project(): string {
  const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-font-capabilities-')));
  const files: Readonly<Record<string, string | Buffer>> = {
    'package.json': '{}\n',
    'node_modules/astro/package.json': '{ "version": "7.4.13" }\n',
    'astro.config.mjs': CONFIG,
    'src/assets/fonts/static.woff2': woff2({
      family: 'Static',
      features: ['liga', 'kern', 'smcp'],
      characters: [
        [0x20, 0x7e],
        [0xa0, 0xff],
      ],
    }),
    'src/assets/fonts/flex.ttf': sfnt({
      family: 'Flex',
      axes: VARIABLE,
      features: ['liga', 'tnum'],
      characters: [
        [0x20, 0x24f],
        [0x400, 0x4ff],
      ],
    }),
  };
  for (const [file, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), text);
  }
  return root;
}

/** A stand-in for the online catalog: Bunny's recorded list, Fontsource's recorded axes for Inter, nothing else. */
function stubOnline(asked: string[]): OnlineFonts {
  const bunny = parseBunnyCatalog(JSON.parse(fs.readFileSync(path.resolve('test/fixtures/fonts/bunnyList.json'), 'utf8')));
  assert.ok(bunny.kind === 'catalog');
  const interAxes = parseFontsourceAxes({
    family: 'Inter',
    axes: {
      ital: { default: '0', min: '0', max: '1', step: '1' },
      opsz: { default: '14', min: '14', max: '32', step: '0.1' },
      wght: { default: '400', min: '100', max: '900', step: '1' },
    },
  });
  assert.ok(interAxes !== undefined);
  return {
    catalog: (request) => {
      asked.push(`catalog:${request?.catalog ?? 'fontsource'}`);
      return Promise.resolve(request?.catalog === 'bunny' ? ok({ fetchedMs: 1, families: bunny.families }) : err({ code: 'online-unreachable' }));
    },
    preview: () => Promise.resolve(err({ code: 'online-unreachable' })),
    variableAxes: (id) => {
      asked.push(`axes:${id}`);
      return Promise.resolve(id === 'inter' ? ok(interAxes) : ok([]));
    },
  };
}

async function capabilities(
  root: string,
  cssVariable: string,
  online: readonly ('fontsource' | 'bunny')[],
  service = testFontService({ port: plainFontPort }),
) {
  const result = await service.capabilities(root, { cssVariable, online }, ALL);
  assert.ok(result.ok, JSON.stringify(result));
  // What the host hands on is what the screen's parser accepts.
  return parseFontCapabilities(JSON.parse(JSON.stringify(result.value)));
}

test('a font file says its features, characters and axes with their defaults; odd tables are damaged', () => {
  const read = readFontMetadata(
    sfnt({
      family: 'Flex',
      axes: VARIABLE,
      features: ['liga', 'tnum', 'liga'],
      characters: [
        [0x41, 0x5a],
        [0x5b, 0x60],
      ],
    }),
  );
  assert.ok(read.kind === 'font');
  assert.deepEqual(read.metadata.features, ['liga', 'tnum']);
  assert.deepEqual(read.metadata.characters, [{ first: 0x41, last: 0x60 }], 'adjacent runs merge');
  assert.deepEqual(read.metadata.axisDefaults, [
    { tag: 'wght', value: 400 },
    { tag: 'wdth', value: 100 },
    { tag: 'opsz', value: 14 },
  ]);
  // The real Inter in the test site maps Latin and carries its features.
  const inter = readFontMetadata(fs.readFileSync(path.resolve('studio/test/fixtures/site/src/assets/fonts/inter-regular.woff2')));
  assert.ok(inter.kind === 'font');
  assert.ok(inter.metadata.features.includes('kern') || inter.metadata.features.includes('liga'), inter.metadata.features.join(','));
  assert.ok(mappedIn(inter.metadata.characters, 0x41, 0x5a) === 26, 'A to Z');
  // A feature list that claims more records than its table holds is damaged, not a crash.
  const lying = sfnt({ family: 'Lie', features: ['liga'] });
  const at = lying.indexOf(Buffer.from('liga')) - 2;
  lying.writeUInt16BE(1000, at);
  assert.equal(readFontMetadata(lying).kind, 'damaged');
});

test('a static uploaded font has no axes; a variable one has exactly its own, with real ranges and defaults', async () => {
  const root = project();
  const flat = await capabilities(root, '--font-static', []);
  assert.deepEqual(flat.axes, { kind: 'known', value: [] });
  assert.deepEqual(flat.features, { kind: 'known', value: ['kern', 'liga', 'smcp'] });
  assert.equal(flat.characters.kind, 'known');
  assert.deepEqual(flat.subsets, { kind: 'unknown' }, 'an upload has no provider list');
  const flex = await capabilities(root, '--font-flex', []);
  assert.deepEqual(flex.axes, {
    kind: 'known',
    value: [
      { tag: 'wght', min: 100, max: 900, default: 400 },
      { tag: 'wdth', min: 75, max: 125, default: 100 },
      { tag: 'opsz', min: 8, max: 144, default: 14 },
    ],
  });
  assert.ok(flex.characters.kind === 'known' && mappedIn(flex.characters.value, 0x400, 0x4ff) === 256, 'Cyrillic is mapped');
});

test('an online family’s character sets and axes come from the lists the person agreed to, and only those', async () => {
  const root = project();
  const asked: string[] = [];
  const service = testFontService({ port: plainFontPort, online: stubOnline(asked) });
  const inter = await capabilities(root, '--font-inter', ['bunny', 'fontsource'], service);
  assert.ok(inter.subsets.kind === 'known' && inter.subsets.value.includes('cyrillic') && inter.subsets.value.includes('latin'));
  assert.deepEqual(
    inter.axes.kind === 'known' ? inter.axes.value.map((axis) => axis.tag).sort() : inter.axes.kind,
    ['ital', 'opsz', 'wght'],
    'a variable family’s axes, from Fontsource',
  );
  const lobster = await capabilities(root, '--font-lobster', ['bunny', 'fontsource'], service);
  assert.ok(lobster.subsets.kind === 'known' && !lobster.subsets.value.includes('greek'), 'a family with limited character sets');
  assert.deepEqual(lobster.axes, { kind: 'known', value: [] }, 'a static family has none');
  // Without the person's agreement nothing is asked: every part stays unknown, never "none".
  asked.length = 0;
  const offline = await capabilities(root, '--font-inter', [], service);
  assert.deepEqual(offline, { subsets: { kind: 'unknown' }, axes: { kind: 'unknown' }, features: { kind: 'unknown' }, characters: { kind: 'unknown' } });
  assert.deepEqual(asked, []);
  const adobe = await capabilities(root, '--font-proxima', ['bunny', 'fontsource'], service);
  assert.deepEqual(adobe.subsets, { kind: 'unknown' }, 'a provider with no list leaves it unknown');
});

test('capabilities and their requests are parsed with bounds', () => {
  assert.throws(() =>
    parseFontCapabilities({
      subsets: { kind: 'known', value: ['Latin!'] },
      axes: { kind: 'unknown' },
      features: { kind: 'unknown' },
      characters: { kind: 'unknown' },
    }),
  );
  assert.throws(() =>
    parseFontCapabilities({
      subsets: { kind: 'unknown' },
      axes: { kind: 'known', value: [{ tag: 'wght', min: 900, max: 100, default: 400 }] },
      features: { kind: 'unknown' },
      characters: { kind: 'unknown' },
    }),
  );
  assert.throws(() =>
    parseFontCapabilities({ subsets: { kind: 'maybe' }, axes: { kind: 'unknown' }, features: { kind: 'unknown' }, characters: { kind: 'unknown' } }),
  );
  assert.throws(() =>
    parseFontCapabilities({
      subsets: { kind: 'unknown' },
      axes: { kind: 'unknown' },
      features: { kind: 'unknown' },
      characters: { kind: 'known', value: [{ first: 5, last: 0x110000 }] },
    }),
  );
  assert.equal(parseFontsourceAxes({ status: 404 }), undefined);
  assert.equal(parseFontsourceAxes({ axes: { wght: { min: 'a', max: '1', default: '1' } } }), undefined);
});
