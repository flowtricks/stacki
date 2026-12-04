// Goal: Desktop's twelve Fonts channels reach the service for the open project only, accept only payloads the
// channel parsers accept, write text through the document actors (never straight to disk) with the bytes they
// read as the witness, create font files only where nothing is, and tell the app about each write. Method:
// register the real handlers on a stand-in registrar that parses each payload as the app's registrar does,
// with a stand-in for the actors that records each write, over a temporary project.
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import test from 'node:test';
import { digestOf } from '#dist/electron/documents/atomicWrite.js';
import { registerFontHandlers } from '#dist/electron/handlers/fontHandlers.js';
import { createIpcRegistrar } from '#dist/electron/lib/ipcRegistrar.js';
import { NO_JOURNAL } from '#dist/electron/project/fonts/fontJournal.js';
import { inProcessFontReader } from '#dist/electron/project/fonts/fontReader.js';
import { OFFLINE } from '../../../helpers/fontServiceHost.ts';
import { parseFontInspection, parseFontsChanged, parseFontsResult, parseFontsState } from '#dist/shared/properties/fonts/fontsReplies.js';
import { woff2 } from '../../../helpers/fontFiles.ts';

function project(): string {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-font-handlers-')));
  const files: Readonly<Record<string, string | Buffer>> = {
    'package.json': '{}\n',
    'node_modules/astro/package.json': '{ "version": "7.4.13" }\n',
    'astro.config.mjs': "import { defineConfig } from 'astro/config';\nexport default defineConfig({});\n",
    'src/layouts/Base.astro': '<html><head><meta charset="utf-8" /></head><body><slot /></body></html>\n',
  };
  for (const [file, content] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), content);
  }
  return root;
}

function desktop(openRoot: string) {
  const handlers = new Map<string, (...args: never[]) => unknown>();
  const noted: (string | undefined)[] = [];
  const actorWrites: string[] = [];
  registerFontHandlers(
    {
      ipcMain: {
        handle: createIpcRegistrar({
          handle: (channel, listener) => {
            handlers.set(channel, listener);
          },
        }),
      },
      assertInProject: (file: string) => {
        assert.ok(file.startsWith(openRoot + path.sep), 'outside the open project');
        return file;
      },
      noteAppWrite: (file?: string) => noted.push(file),
      showOpenDialog: () => Promise.resolve({ canceled: true, filePaths: [] }),
      // The actors' contract as the port relies on it: written only while the file holds the witnessed bytes.
      documents: {
        writeText: (file: string, text: string, base: ReturnType<typeof digestOf>) => {
          actorWrites.push(file);
          if (digestOf(fs.readFileSync(file, 'utf8')) !== base) {
            return { tag: 'rejected', reason: 'region-externally-modified', message: 'changed', diskChecksum: undefined };
          }
          fs.writeFileSync(file, text);
          return { tag: 'applied', checksum: digestOf(text), inverse: [] };
        },
      },
    },
    { reader: inProcessFontReader, journal: NO_JOURNAL, online: OFFLINE },
  );
  const call = async (channel: string, payload: unknown): Promise<unknown> => {
    const handler = handlers.get(channel);
    assert.ok(handler !== undefined, channel);
    return Reflect.apply(handler, undefined, [{}, payload]);
  };
  return { call, noted, actorWrites, channels: [...handlers.keys()] };
}

test('the channels describe, check, set up and undo the open project through the actors', async () => {
  const root = project();
  const app = desktop(root);
  assert.deepEqual(app.channels.sort(), [
    'fonts:capabilities',
    'fonts:catalog',
    'fonts:change',
    'fonts:choose',
    'fonts:fileSample',
    'fonts:inspect',
    'fonts:onlinePreview',
    'fonts:packageFonts',
    'fonts:preview',
    'fonts:previewChange',
    'fonts:read',
    'fonts:recover',
    'fonts:revert',
    'fonts:sample',
    'fonts:setUp',
  ]);
  const state = parseFontsResult(await app.call('fonts:read', { projectPath: root }), parseFontsState);
  assert.ok(state.ok);
  const dropped = path.join(path.dirname(root), `${path.basename(root)}-Brand.woff2`);
  fs.writeFileSync(dropped, woff2({ family: 'Brand' }));
  const inspection = parseFontsResult(await app.call('fonts:inspect', { projectPath: root, request: { paths: [dropped] } }), parseFontInspection);
  assert.ok(inspection.ok);
  const file = inspection.value.files[0];
  assert.ok(file?.kind === 'ready');
  const request = {
    revision: state.value.revision,
    family: 'Brand',
    cssVariable: '--font-brand',
    fallback: 'sans-serif',
    preload: true,
    head: 'src/layouts/Base.astro',
    source: { kind: 'upload', faces: [{ token: file.token, weight: '400', style: 'normal' }] },
  };
  const changed = parseFontsResult(await app.call('fonts:setUp', { projectPath: root, request }), parseFontsChanged);
  assert.ok(changed.ok && changed.value.undo !== undefined);
  assert.deepEqual(app.actorWrites, [path.join(root, 'astro.config.mjs'), path.join(root, 'src/layouts/Base.astro')]);
  assert.deepEqual(app.noted, [
    path.join(root, 'src/assets/fonts/brand-400.woff2'),
    path.join(root, 'astro.config.mjs'),
    path.join(root, 'src/layouts/Base.astro'),
  ]);
  await app.call('fonts:revert', { projectPath: root, request: { token: changed.value.undo, direction: 'undo' } });
  assert.equal(fs.existsSync(path.join(root, 'src/assets/fonts/brand-400.woff2')), false);
  assert.equal(
    fs.readFileSync(path.join(root, 'astro.config.mjs'), 'utf8'),
    "import { defineConfig } from 'astro/config';\nexport default defineConfig({});\n",
  );
  const cancelled = parseFontsResult(await app.call('fonts:choose', { projectPath: root }), parseFontInspection);
  assert.deepEqual(cancelled, { ok: true, value: { files: [] } });
});

test('another project and malformed payloads are refused before the service sees them', async () => {
  const root = project();
  const other = project();
  const app = desktop(root);
  await assert.rejects(app.call('fonts:read', { projectPath: other }));
  await assert.rejects(app.call('fonts:inspect', { projectPath: root, request: { paths: ['relative.woff2'] } }));
  await assert.rejects(app.call('fonts:setUp', { projectPath: root, request: { family: 'X' } }));
  await assert.rejects(app.call('fonts:revert', { projectPath: root, request: { token: '../../x', direction: 'undo' } }));
});
