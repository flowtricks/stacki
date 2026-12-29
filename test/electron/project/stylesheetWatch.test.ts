// Goal: every way a stylesheet comes, moves or goes while a project is open is told to the renderer as `css:changed`,
// so the lists of stylesheets follow at once: one Stacki makes itself (whose event the watcher takes for the echo of a
// write), one made outside it, an empty one, one in a new folder or in a top folder made later, a rename and a delete.
// A save that only changes text says so (`contentOnly`), so no list is read for it, and a burst is one message.
// The same rule holds for the other files Stacki makes: a picture and a data file reach the assets and the CMS.
// Method: the real watcher over the real `fs.watch` and the real document actors in a temporary project. Each case
// waits for the message it expects; the watcher is first seen to be live, because the system arms it a moment later.
// One project is opened by a spelling of its folder that is not the disk's own: on Windows a mapped drive or a short name
// (GitHub's temporary folder is C:\Users\RUNNER~1), here another letter case, which the same system call resolves.
import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { buildProject, removeProject } from '../../helpers/projectFixtures.ts';
import { waitFor } from '../../helpers/waitFor.js';
import { createNodeDocumentActors } from '#dist/electron/documents/documentActors.js';
import { MEDIA_EXT } from '#dist/electron/project/assetFiles.js';
import { watchProject, type WatchedProject } from '#dist/electron/project/projectWatcher.js';

interface Sent {
  readonly channel: string;
  readonly contentOnly: boolean;
}

async function open(context: TestContext, spelledAs: (root: string) => string = (root) => root) {
  const built = buildProject({ 'package.json': '{}', 'src/pages/index.astro': '', 'src/styles/global.css': '', 'public/a.txt': '' });
  // The system names files by their real path, and the temporary folder is a link on macOS.
  const root = fs.realpathSync(built.root);
  const sent: Sent[] = [];
  let watched: WatchedProject | undefined = undefined;
  const heard = (): WatchedProject | undefined => watched;
  const documents = createNodeDocumentActors({ log: () => {}, schedule: (task) => setImmediate(task), created: (file) => heard()?.created(file) });
  watched = watchProject({
    projectPath: spelledAs(root),
    send: (channel, payload) => sent.push({ channel, contentOnly: Reflect.get(Object(payload), 'contentOnly') === true }),
    isSelfWrite: (file) => documents.echoes(file),
    noteExternalChange: (file) => documents.noteExternalChange(file),
    notePageMayHaveChanged: () => undefined,
    scheduleThumb: () => undefined,
    mediaPattern: MEDIA_EXT,
  });
  context.after(() => {
    heard()?.close();
    removeProject(built.root);
  });
  const file = (relative: string): string => path.join(root, ...relative.split('/'));
  const moved = (): boolean => sent.some((entry) => entry.channel === 'css:changed' && !entry.contentOnly);
  /** Runs `change` and answers once `channel` was sent for it. */
  const tells = async (what: string, channel: string, change: () => void): Promise<void> => {
    await quiet(sent);
    change();
    await waitFor({
      what: `${channel} for ${what}`,
      read: () => (channel === 'css:changed' ? moved() : sent.some((entry) => entry.channel === channel)),
      until: (told) => told,
    });
  };
  for (const folder of ['src', 'public', '']) {
    // Written until heard: the first events can precede the system's watcher.
    const probe = file(`${folder === '' ? '' : `${folder}/`}probe.css`);
    let round = 0;
    await waitFor({
      what: `the watcher of ${folder || 'the root'}`,
      read: () => {
        round += 1;
        if (round % 10 === 1) {
          fs.rmSync(probe, { force: true });
          fs.writeFileSync(probe, '');
        }
        return moved();
      },
      until: (live) => live,
    });
    await quiet(sent);
  }
  return { root, file, sent, documents, tells };
}

// Empties `sent` once nothing more arrives: the last change's own debounced messages are then in, not mistaken for the next's.
async function quiet(sent: Sent[]): Promise<void> {
  let seen = -1;
  let since = Date.now();
  await waitFor({
    what: 'the watcher at rest',
    read: () => {
      if (sent.length !== seen) {
        seen = sent.length;
        since = Date.now();
      }
      return Date.now() - since;
    },
    until: (restMs) => restMs > 400,
  });
  sent.splice(0);
}

test('a stylesheet Stacki makes is told, an empty one included; saving its text is not a new file', async (context) => {
  const { file, sent, documents, tells } = await open(context);
  await tells('an empty stylesheet made in Stacki', 'css:changed', () => {
    assert.ok(documents.create(file('src/styles/new.css'), '').ok);
  });
  await tells('one made in public', 'css:changed', () => {
    assert.ok(documents.create(file('public/new.css'), '').ok);
  });
  await tells('one at the project root', 'css:changed', () => {
    assert.ok(documents.create(file('new.scss'), '').ok);
  });
  await quiet(sent);
  assert.equal(documents.writeCurrent(file('src/styles/new.css'), '.a {}').tag, 'applied');
  await tells('the next file, after a save that says nothing', 'css:changed', () => fs.writeFileSync(file('src/styles/last.css'), ''));
  assert.equal(sent.filter((entry) => entry.channel === 'css:changed').length, 1);
});

test('a stylesheet made, renamed, moved or removed outside Stacki is told, wherever stylesheets are listed from', async (context) => {
  const { file, tells } = await open(context);
  await tells('a new file', 'css:changed', () => fs.writeFileSync(file('src/styles/outside.css'), '.a {}'));
  await tells('a rename', 'css:changed', () => fs.renameSync(file('src/styles/outside.css'), file('src/styles/renamed.css')));
  await tells('a move to another folder', 'css:changed', () => fs.renameSync(file('src/styles/renamed.css'), file('public/moved.css')));
  await tells('a delete in public', 'css:changed', () => fs.rmSync(file('public/moved.css')));
  await tells('a Sass file', 'css:changed', () => fs.writeFileSync(file('src/styles/theme.scss'), ''));
  await tells('a delete', 'css:changed', () => fs.rmSync(file('src/styles/theme.scss')));
});

test('a folder that brings stylesheets, takes them away, or is a top folder made later is told', async (context) => {
  const { root, file, tells } = await open(context);
  // Filled out of sight first, then moved in: the system names only the folder.
  const outside = fs.mkdtempSync(path.join(path.dirname(root), 'stacki-stylesheet-folder-'));
  context.after(() => fs.rmSync(outside, { recursive: true, force: true }));
  fs.mkdirSync(path.join(outside, 'theme'));
  fs.writeFileSync(path.join(outside, 'theme/dark.css'), '');
  await tells('a folder moved in', 'css:changed', () => fs.renameSync(path.join(outside, 'theme'), file('src/theme')));
  await tells('the folder renamed', 'css:changed', () => fs.renameSync(file('src/theme'), file('src/skins')));
  await tells('the folder removed', 'css:changed', () => fs.rmSync(file('src/skins'), { recursive: true }));
  await tells('the top folder styles', 'css:changed', () => fs.mkdirSync(file('styles')));
  await tells('a file in it', 'css:changed', () => fs.writeFileSync(file('styles/site.css'), ''));
});

test('a file Stacki made that is moved into the style folders from outside them is told', async (context) => {
  const { file, documents, tells } = await open(context);
  fs.mkdirSync(file('notes'));
  assert.ok(documents.create(file('notes/draft.css'), '.a {}').ok);
  await tells('the move', 'css:changed', () => fs.renameSync(file('notes/draft.css'), file('src/styles/draft.css')));
});

test('a burst of new stylesheets is a few messages, not one each', async (context) => {
  const { file, sent, tells } = await open(context);
  await tells('two hundred files', 'css:changed', () => {
    for (let index = 0; index < 200; index += 1) {
      fs.writeFileSync(file(`src/styles/burst-${index}.css`), '');
    }
  });
  await waitFor({ what: 'the burst at rest', read: () => sent.length, until: (count) => count > 0 });
  assert.ok(sent.filter((entry) => entry.channel === 'css:changed').length <= 2);
});

test('a picture and a data file Stacki makes are told to the assets and the CMS', async (context) => {
  const { file, documents, tells } = await open(context);
  await tells('a picture', 'assets:changed', () => assert.ok(documents.create(file('src/logo.svg'), '<svg/>').ok));
  await tells('a data file', 'cms:changed', () => assert.ok(documents.create(file('src/team.json'), '[]').ok));
  await tells('a Markdown page', 'fs:changed', () => assert.ok(documents.create(file('src/pages/note.md'), '').ok));
});

test('a project opened by another spelling of its folder is told of the files Stacki makes', async (context) => {
  // The folder's own name in capitals: the same folder where the disk ignores case, no folder at all where it does not.
  const capitals = (root: string): string => {
    const other = path.join(path.dirname(root), path.basename(root).toUpperCase());
    return fs.existsSync(other) ? other : root;
  };
  const { file, documents, tells } = await open(context, capitals);
  await tells('an empty stylesheet', 'css:changed', () => assert.ok(documents.create(file('src/styles/new.css'), '').ok));
  await tells('a picture', 'assets:changed', () => assert.ok(documents.create(file('src/logo.svg'), '<svg/>').ok));
});
