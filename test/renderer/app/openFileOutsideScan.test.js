// Goal: a component opened from outside the folders the project scan lists (`src/sanity/Block.astro`) stays open when
// the window takes focus back or a file changes, and a file that is really gone still closes. A focus event is what a
// click in the Navigator after a click on the canvas sends, so closing on it emptied the editor as a row was opened.
// Method: the shipping useFileEvents hook is bundled and rendered in JSDOM over a scan that does not list the open
// file; main's page read is stood in for by one that answers with the shipping parser's result, or rejects as it does
// for a missing file. The window's focus and the watcher's event are sent, and what the hook closes is recorded.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const crypto = require('node:crypto');
const esbuild = require('esbuild');
const { JSDOM } = require('jsdom');
const { parsePage } = require('#dist/electron/parse/astroParser.js');
const { repoPath } = require('../../helpers/sources.js');
const { waitFor } = require('../../helpers/waitFor.js');

const OPEN = '/site/src/sanity/Block.astro';
const SOURCE = '<Component {...props}>\n  {content}\n</Component>\n';

async function loadHook() {
  const outfile = path.join(repoPath('node_modules/.stacki-test'), 'open-file-outside-scan.js');
  await esbuild.build({
    stdin: { contents: "export { useFileEvents } from './src/app/state/appHistory';", resolveDir: repoPath('.'), loader: 'ts' },
    outfile,
    bundle: true,
    format: 'cjs',
    platform: 'node',
    jsx: 'automatic',
    external: ['react', 'react-dom', 'react/jsx-runtime'],
    loader: { '.css': 'empty' },
    logLevel: 'silent',
  });
  return require(outfile).useFileEvents;
}

// The editor with `OPEN` on screen, as far as the hook reads it. `disk.there` is whether main can still read the file.
async function openEditor(context) {
  const dom = new JSDOM('<!doctype html><div id="root"></div>', { pretendToBeVisual: true });
  global.window = dom.window;
  global.document = dom.window.document;
  global.IS_REACT_ACT_ENVIRONMENT = true;
  const disk = { there: true, reads: 0, changed: undefined };
  dom.window.avb = {
    readPage: async () => {
      disk.reads += 1;
      if (!disk.there) {
        throw new Error('ENOENT: no such file or directory');
      }
      const checksum = crypto.createHash('sha256').update(SOURCE).digest('hex');
      return { ...parsePage(SOURCE, { locs: true }), source: SOURCE, checksum };
    },
    onFsChanged: (callback) => {
      disk.changed = callback;
      return () => {};
    },
  };
  const useFileEvents = await loadHook();
  const React = require('react');
  const { createRoot } = require('react-dom/client');
  const { act } = React;
  const closed = [];
  const page = { kind: 'component', name: 'Block', path: OPEN };
  const stable = {
    core: {
      pageStateRef: { current: { currentPage: page, pageState: undefined } },
      projectRef: { current: { path: '/site' } },
      setCurrentPage: (next) => closed.push(next),
      setPageState: () => {},
      setSelectedId: () => {},
    },
    lifecycle: {
      dropPageHistory: () => {},
      pageLoadRef: { current: {} },
      rescan: async () => ({ pages: [{ path: '/site/src/pages/index.astro' }], components: [], layouts: [] }),
    },
    outside: { surfaceOutsideEdit: async () => {} },
  };
  function Editor() {
    useFileEvents(stable.core, stable.lifecycle, stable.outside);
    return undefined;
  }
  const root = createRoot(dom.window.document.getElementById('root'));
  await act(async () => root.render(React.createElement(Editor)));
  context.after(async () => {
    await act(async () => root.unmount());
    dom.window.close();
  });
  const focus = () => dom.window.dispatchEvent(new dom.window.Event('focus'));
  return { disk, closed, focus };
}

test('a component outside the scanned folders stays open on focus and on a file change', async (context) => {
  const { disk, closed, focus } = await openEditor(context);
  focus();
  await waitFor({ what: 'the open file looked for on disk', read: () => disk.reads, until: (reads) => reads > 0 });
  const afterFocus = disk.reads;
  disk.changed({ files: ['/site/src/styles/base.css'] });
  await waitFor({ what: 'the file change looking for it again', read: () => disk.reads, until: (reads) => reads > afterFocus });
  await new Promise(setImmediate);
  assert.deepEqual(closed, []);
});

test('a component outside the scanned folders closes once its file is gone', async (context) => {
  const { disk, closed, focus } = await openEditor(context);
  disk.there = false;
  focus();
  await waitFor({ what: 'the deleted file closed', read: () => closed.length, until: (count) => count > 0 });
  assert.deepEqual(closed, [undefined]);
});
