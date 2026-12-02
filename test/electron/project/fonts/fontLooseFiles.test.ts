// Goal: a font file in the project that nothing sets up can be previewed and set up from its own row, safely.
// Its preview is read in the reading process and bounded (a damaged file, an oversize file and a missing one each
// fall back with their reason); "Set up" inspects the project file itself, so the setup reuses it instead of
// copying it, and a path that leaves the project or a damaged file is refused with nothing written. The other
// setups carry the code that loads them, for the code view. Method: temporary projects with synthetic fonts
// (test/helpers/fontFiles.ts), the service Desktop calls, an offline catalog (no network).
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import test from 'node:test';
import { plainFontPort } from '#dist/electron/project/fonts/fontFiles.js';
import { FILE_SAMPLE_LIMITS, SampleQueue } from '#dist/electron/project/fonts/fontSamples.js';
import { SAMPLE_LIMITS, parseFontSample } from '#dist/shared/properties/fonts/fontChanges.js';
import { parseFontsState } from '#dist/shared/properties/fonts/fontsReplies.js';
import { woff2 } from '../../../helpers/fontFiles.ts';
import { testFontService } from '../../../helpers/fontServiceHost.ts';

const ALL = { fonts: true, code: true, assets: true };
const LINK = '<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Roboto:wght@400;700&display=swap" />';

function project(extra: Readonly<Record<string, string | Buffer>> = {}): string {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-font-loose-')));
  const files: Readonly<Record<string, string | Buffer>> = {
    'package.json': '{}\n',
    'node_modules/astro/package.json': '{ "version": "7.4.13" }\n',
    'astro.config.mjs': "import { defineConfig } from 'astro/config';\nexport default defineConfig({});\n",
    'src/layouts/Base.astro': `---\n---\n<html><head>${LINK}<title>x</title></head><body><slot /></body></html>\n`,
    'src/styles/global.css':
      "@font-face {\n  font-family: 'Brand';\n  src: url('/fonts/brand.woff2') format('woff2');\n  font-weight: 400;\n}\n@import url('https://fonts.googleapis.com/css2?family=Lora');\n",
    'public/fonts/brand.woff2': woff2({ family: 'Brand' }),
    'src/assets/fonts/inter-regular.woff2': woff2({ family: 'Inter', weight: 400 }),
    'src/assets/fonts/inter-bold.woff2': woff2({ family: 'Inter', weight: 700 }),
    ...extra,
  };
  for (const [file, content] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), content);
  }
  return root;
}

function value<T>(result: { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: unknown }): T {
  assert.ok(result.ok, JSON.stringify(result));
  return result.value;
}

test('other setups carry their code; loose files carry their size', () => {
  const root = project();
  const service = testFontService({ port: plainFontPort });
  const state = parseFontsState(JSON.parse(JSON.stringify(value(service.read(root, ALL)))));
  const face = state.other.find((each) => each.kind === 'font-face');
  assert.match(face?.code ?? '', /^@font-face \{[\s\S]*font-family: 'Brand'[\s\S]*\}$/);
  const link = state.other.find((each) => each.kind === 'google-link' && each.family === 'Roboto');
  assert.equal(link?.code, LINK);
  const imported = state.other.find((each) => each.kind === 'google-link' && each.family === 'Lora');
  assert.equal(imported?.code, "@import url('https://fonts.googleapis.com/css2?family=Lora');");
  const loose = state.other.filter((each) => each.kind === 'loose-file');
  assert.deepEqual(
    loose.map((each) => each.file),
    ['src/assets/fonts/inter-bold.woff2', 'src/assets/fonts/inter-regular.woff2'],
  );
  assert.ok(loose.every((each) => each.bytes !== undefined && each.bytes > 0 && each.code === undefined));
});

test('"Set up" inspects the project files themselves and the setup reuses them', async () => {
  const root = project();
  const service = testFontService({ port: plainFontPort });
  const files = ['src/assets/fonts/inter-regular.woff2', 'src/assets/fonts/inter-bold.woff2'];
  const inspection = value(await service.inspect(root, { paths: [], projectFiles: files }, ALL));
  assert.deepEqual(
    inspection.files.map((each) => (each.kind === 'ready' ? `${each.family}/${each.weight}/${each.existing}` : each.reason)),
    ['Inter/400/src/assets/fonts/inter-regular.woff2', 'Inter/700/src/assets/fonts/inter-bold.woff2'],
  );
  const state = value(service.read(root, ALL));
  const faces = inspection.files.flatMap((each) => (each.kind === 'ready' ? [{ token: each.token, weight: String(each.weight), style: each.style }] : []));
  const plan = value(
    service.preview(
      root,
      {
        revision: state.revision,
        family: 'Inter',
        cssVariable: '--font-inter',
        fallback: 'sans-serif',
        preload: false,
        head: undefined,
        source: { kind: 'upload', faces },
      },
      ALL,
    ),
  );
  // No font file is added: the config names the files already there.
  assert.deepEqual(
    plan.changes.map((change) => change.kind),
    ['edit-config'],
  );
  assert.match(plan.changes[0]?.added ?? '', /src\/assets\/fonts\/inter-regular\.woff2/);
});

test('a missing file, a path out of the project, a link out and a damaged file are refused, nothing staged', async () => {
  const outside = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-font-outside-')));
  fs.writeFileSync(path.join(outside, 'evil.woff2'), woff2({ family: 'Evil' }));
  const root = project({ 'src/assets/fonts/broken.woff2': Buffer.from('wOF2 this is not a font at all, only bytes') });
  fs.symlinkSync(path.join(outside, 'evil.woff2'), path.join(root, 'src/assets/fonts/linked.woff2'));
  const service = testFontService({ port: plainFontPort });
  const inspection = value(
    await service.inspect(
      root,
      {
        paths: [],
        projectFiles: ['src/assets/fonts/gone.woff2', 'src/assets/fonts/linked.woff2', 'src/assets/fonts/broken.woff2'],
      },
      ALL,
    ),
  );
  assert.deepEqual(
    inspection.files.map((each) => (each.kind === 'refused' ? `${each.name}:${each.reason}` : 'ready')),
    ['gone.woff2:unreadable', 'linked.woff2:unreadable', 'broken.woff2:damaged'],
  );
  // Escaping paths never reach the service: the request parser refuses them.
  const { parseFontInspectRequest } = await import('#dist/shared/properties/fonts/fontsContract.js');
  assert.throws(() => parseFontInspectRequest({ paths: [], projectFiles: ['../outside/evil.woff2'] }));
  assert.throws(() => parseFontInspectRequest({ paths: [], projectFiles: ['/etc/passwd'] }));
});

test('a loose file is drawn in itself; damaged, oversize and missing files fall back with their reason', async () => {
  const oversize = Buffer.concat([woff2({ family: 'Big' }), Buffer.alloc(SAMPLE_LIMITS.faceBytesMax + 1)]);
  const root = project({
    'src/assets/fonts/broken.woff2': Buffer.from('wOF2 this is not a font at all, only bytes'),
    'src/assets/fonts/huge.woff2': oversize,
    'src/assets/fonts/notes.txt': 'not a font',
  });
  const service = testFontService({ port: plainFontPort });
  const sampled = async (file: string) => parseFontSample(value(await service.fileSample(root, { file }, ALL)));
  const bold = await sampled('src/assets/fonts/inter-bold.woff2');
  assert.equal(bold.kind, 'faces');
  assert.ok(bold.kind === 'faces');
  assert.deepEqual(
    bold.faces.map((face) => `${face.weight}/${face.style}`),
    ['700/normal'],
  );
  assert.deepEqual(await sampled('src/assets/fonts/broken.woff2'), { kind: 'missing', reason: 'unreadable' });
  assert.deepEqual(await sampled('src/assets/fonts/huge.woff2'), { kind: 'missing', reason: 'too-large' });
  assert.deepEqual(await sampled('src/assets/fonts/gone.woff2'), { kind: 'missing', reason: 'no-file' });
  assert.deepEqual(await sampled('src/assets/fonts/notes.txt'), { kind: 'missing', reason: 'unreadable' });
  // Without the Fonts permission nothing is read.
  assert.deepEqual(await service.fileSample(root, { file: 'src/assets/fonts/inter-bold.woff2' }, { fonts: false, code: true, assets: true }), {
    ok: false,
    error: { code: 'needs-permission' },
  });
});

test('a family group loads each file in its own weight', async () => {
  const root = project();
  const service = testFontService({ port: plainFontPort });
  const weights = await Promise.all(
    ['src/assets/fonts/inter-regular.woff2', 'src/assets/fonts/inter-bold.woff2'].map(async (file) => {
      const sample = value(await service.fileSample(root, { file }, ALL));
      return sample.kind === 'faces' ? sample.faces[0]?.weight : sample.reason;
    }),
  );
  assert.deepEqual(weights, ['400', '700']);
});

test('previews are read a few at a time and the waiting line is bounded', async () => {
  const queue = new SampleQueue();
  let running = 0;
  let most = 0;
  const releases: (() => void)[] = [];
  const read = () =>
    new Promise<{ readonly kind: 'missing'; readonly reason: 'no-file' }>((resolve) => {
      running += 1;
      most = Math.max(most, running);
      releases.push(() => {
        running -= 1;
        resolve({ kind: 'missing', reason: 'no-file' });
      });
    });
  const total = FILE_SAMPLE_LIMITS.concurrentMax + FILE_SAMPLE_LIMITS.waitingMax + 3;
  const all = Array.from({ length: total }, () => queue.run(read));
  // The reads past the line are refused at once, without waiting.
  const refused = await Promise.race([Promise.all(all.slice(-3)), new Promise((resolve) => setTimeout(() => resolve('waited'), 200))]);
  assert.deepEqual(refused, [
    { kind: 'missing', reason: 'unreadable' },
    { kind: 'missing', reason: 'unreadable' },
    { kind: 'missing', reason: 'unreadable' },
  ]);
  for (let step = 0; step < total && releases.length > 0; step += 1) {
    releases.shift()?.();
    await new Promise((resolve) => setImmediate(resolve));
  }
  await Promise.all(all);
  assert.equal(most, FILE_SAMPLE_LIMITS.concurrentMax);
});
