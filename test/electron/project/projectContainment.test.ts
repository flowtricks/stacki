// Goal: a project opened through a symbolic link (macOS's /var is /private/var, or any folder a person linked) works
// as if opened by its real path: Fonts reads it, and writes inside it pass the "outside the open project" guard,
// while a real path outside the project, a link inside it that points out, and the root itself stay refused. The bug
// this holds shut: the app recorded the project as opened while handlers resolved links, so every resolved path
// looked outside ("Couldn't read this project's fonts", "Refusing to touch a file outside the open project").
// Method: a temporary real project, a link to it and a folder outside it are made on disk. The pure rule
// (project/projectContainment.ts) is called with the real file system for each kind of path, inside and outside.
// Then the real Fonts handlers are registered over a stand-in registrar whose guard is the app's own rule for a
// project opened by the link, and `fonts:read` is called with the link's path, as the renderer sends it.
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import test from 'node:test';
import { registerFontHandlers } from '#dist/electron/handlers/fontHandlers.js';
import { createIpcRegistrar } from '#dist/electron/lib/ipcRegistrar.js';
import { NO_JOURNAL } from '#dist/electron/project/fonts/fontJournal.js';
import { inProcessFontReader } from '#dist/electron/project/fonts/fontReader.js';
import { isInsideProject, projectRootsOf, realPathOf } from '#dist/electron/project/projectContainment.js';
import { parseFontsResult, parseFontsState } from '#dist/shared/properties/fonts/fontsReplies.js';
import { OFFLINE } from '../../helpers/fontServiceHost.ts';

const SYSTEM = { realpath: (target: string) => fs.realpathSync(target) };

function layout(): { readonly real: string; readonly link: string; readonly outside: string } {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-containment-'));
  const real = path.join(base, 'real-site');
  const outside = path.join(base, 'outside');
  const files: Readonly<Record<string, string>> = {
    'package.json': '{}\n',
    'node_modules/astro/package.json': '{ "version": "7.4.13" }\n',
    'astro.config.mjs': "import { defineConfig } from 'astro/config';\nexport default defineConfig({});\n",
    'src/layouts/Base.astro': '<html><head><meta charset="utf-8" /></head><body><slot /></body></html>\n',
  };
  for (const [file, content] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(real, file)), { recursive: true });
    fs.writeFileSync(path.join(real, file), content);
  }
  fs.mkdirSync(outside, { recursive: true });
  fs.writeFileSync(path.join(outside, 'secret.txt'), 'not the project\n');
  const link = path.join(base, 'linked-site');
  fs.symlinkSync(real, link, 'dir');
  // A link inside the project that leads out of it.
  fs.symlinkSync(outside, path.join(real, 'escape'), 'dir');
  return { real, link, outside };
}

test('a project opened through a link holds both spellings, the one it was opened by kept for display', () => {
  const { real, link } = layout();
  const roots = projectRootsOf(link, SYSTEM);
  assert.equal(roots.opened, link, 'the project keeps the path it was opened by');
  assert.equal(roots.real, fs.realpathSync(real), 'its real path is resolved once, on open');
  const missing = projectRootsOf(path.join(link, 'gone'), SYSTEM);
  assert.equal(missing.real, missing.opened, 'a folder that cannot be resolved keeps its own spelling');
});

test('inside by either spelling, including a file not written yet; outside stays outside', () => {
  const { real, link, outside } = layout();
  const roots = projectRootsOf(link, SYSTEM);
  const realRoot = fs.realpathSync(real);
  const inside = (file: string) => isInsideProject(roots, file, SYSTEM);
  assert.ok(inside(path.join(link, 'package.json')), 'as opened');
  assert.ok(inside(path.join(realRoot, 'package.json')), 'as a handler resolved it');
  assert.ok(inside(path.join(realRoot, 'src', 'styles', 'new.css')), 'a file and folder not made yet, under the real root');
  assert.ok(!inside(path.join(outside, 'secret.txt')), 'a real path outside the project');
  assert.ok(!inside(path.join(fs.realpathSync(outside), 'new.txt')), 'a new file outside the project');
  assert.ok(!inside(path.join(realRoot, 'escape', 'secret.txt')), 'a link inside the project that leads out, by its real path');
  assert.ok(!inside(path.join(realRoot, '..', 'outside', 'secret.txt')), 'a climb out of the real root');
  assert.ok(!inside(realRoot), 'the root itself is not a file inside it');
  assert.ok(!inside(link), 'nor is the link to it');
});

test('a real path joins the parts not made yet onto the nearest folder that exists', () => {
  const { real, link } = layout();
  assert.equal(realPathOf(path.join(link, 'a', 'b.css'), SYSTEM), path.join(fs.realpathSync(real), 'a', 'b.css'));
  assert.throws(() => realPathOf('relative/path', SYSTEM), /realPathOf: the path is absolute/);
});

test('Fonts reads a project opened through a link, and refuses a path outside it', async () => {
  const { link, outside } = layout();
  const roots = projectRootsOf(link, SYSTEM);
  const handlers = new Map<string, (...args: never[]) => unknown>();
  registerFontHandlers(
    {
      ipcMain: {
        handle: createIpcRegistrar({
          handle: (channel, listener) => {
            handlers.set(channel, listener);
          },
        }),
      },
      // The app's own guard (electron/main.ts assertInProject) for a project opened by the link.
      assertInProject: (file: string) => {
        if (!isInsideProject(roots, file, SYSTEM)) {
          throw new Error('Refusing to touch a file outside the open project.');
        }
        return path.resolve(file);
      },
      noteAppWrite: () => undefined,
      showOpenDialog: () => Promise.resolve({ canceled: true, filePaths: [] }),
      documents: { writeText: () => ({ tag: 'rejected', reason: 'region-externally-modified', message: 'unused', diskChecksum: undefined }) },
    },
    { reader: inProcessFontReader, journal: NO_JOURNAL, online: OFFLINE },
  );
  const read = handlers.get('fonts:read');
  assert.ok(read !== undefined);
  const call = async (payload: unknown): Promise<unknown> => Reflect.apply(read, undefined, [{}, payload]);
  const state = parseFontsResult(await call({ projectPath: link }), parseFontsState);
  assert.ok(state.ok, 'the fonts of a linked project read');
  await assert.rejects(call({ projectPath: outside }), /outside the open project/);
});
