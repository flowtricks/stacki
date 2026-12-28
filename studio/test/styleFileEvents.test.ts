// Goal: Studio's editor hears when a stylesheet or component comes or goes, so its style location list follows a file
// made by another editor, an agent or a pull. An edit to a stylesheet's text says no such thing: a drag saves many
// times a second and must not list the project's files each time.
// Method: the notification server over a stand-in watcher and one stand-in client; each case emits watcher events and
// reads what the client was sent, up to the `project-changed` event every burst ends in.
import assert from 'node:assert/strict';
import { EventEmitter, once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import type { ServerResponse } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import type { ViteDevServer } from 'vite';
import { createAstroNotifications } from '../src/features/notifications/astroNotificationServer';

test('style files that come or go are told once a burst; a text edit is not', async (context) => {
  const root = await mkdtemp(path.join(tmpdir(), 'studio-style-events-'));
  const watcher = new EventEmitter();
  const httpServer = new EventEmitter();
  const wire = new EventEmitter();
  // Only the watcher and the server's close are used.
  const server = { watcher, httpServer } as unknown as ViteDevServer;
  const response = Object.assign(new EventEmitter(), {
    writeHead: () => undefined,
    end: () => undefined,
    write: (text: string) => {
      if (text.includes('project-changed')) {
        wire.emit('burst', text);
      }
      return true;
    },
  });
  // The stand-in client has what the server calls.
  createAstroNotifications(server, root)(response as unknown as ServerResponse);
  context.after(async () => {
    response.emit('close');
    httpServer.emit('close');
    await rm(root, { recursive: true, force: true });
  });
  const told = async (events: readonly (readonly [string, string])[]): Promise<number> => {
    const burst = once(wire, 'burst');
    for (const [event, file] of events) {
      watcher.emit('all', event, path.join(root, file));
    }
    const heard: readonly unknown[] = await burst;
    return String(heard[0]).split('event: style-files-changed').length - 1;
  };
  assert.equal(await told([['add', 'src/styles/new.css']]), 1);
  assert.equal(
    await told([
      ['unlink', 'src/styles/new.css'],
      ['add', 'public/renamed.scss'],
    ]),
    1,
  );
  assert.equal(await told([['add', 'src/components/Card.astro']]), 1);
  assert.equal(await told([['addDir', 'src/themes']]), 1);
  assert.equal(await told([['change', 'src/styles/global.css']]), 0);
  assert.equal(await told([['add', 'src/data.json']]), 0);
});
