// Goal: the CMS forms' "Open as code" button opens the file behind the form, named project-relative, and only once
// what the form still holds is on disk. It is drawn only where the host offers it (a role with the Files panel, and
// Desktop rather than Studio), for every kind of file the forms show: a constants module's single values, a list
// inside a module, JSON and YAML data files, and content collection entries in Markdown and JSON.
//
// Method: bundle the real CmsView and ContentView, mount them in jsdom behind a scripted preload bridge whose writes
// stay pending until the test answers them, press the button and read what the host was asked to open, and when.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const { buildSync } = require('esbuild');
const { JSDOM } = require('jsdom');
const { repoPath } = require('../../helpers/sources.js');

const directory = repoPath('node_modules/.stacki-test');
fs.mkdirSync(directory, { recursive: true });
const bundle = (entry, name) => {
  const output = path.join(directory, name);
  buildSync({
    entryPoints: [repoPath(entry)],
    outfile: output,
    inject: [repoPath('test/helpers/toastCaptureEntry.js')],
    bundle: true,
    platform: 'node',
    format: 'cjs',
    jsx: 'automatic',
    external: ['react', 'react-dom', 'react/jsx-runtime', '@uiw/react-codemirror', '@codemirror/*', 'codemirror'],
    logLevel: 'silent',
  });
  return output;
};
const cmsOutput = bundle('src/features/cms/CmsView.tsx', 'open-as-code-cms.cjs');
const contentOutput = bundle('src/features/content/ContentView.tsx', 'open-as-code-content.cjs');
const dom = new JSDOM('<!doctype html><div id="root"></div>', { pretendToBeVisual: true });
global.window = dom.window;
for (const name of ['document', 'navigator', 'HTMLElement', 'HTMLInputElement', 'Element', 'Node', 'getComputedStyle']) {
  global[name] = dom.window[name];
}
global.requestAnimationFrame = (callback) => setTimeout(callback, 0);
global.cancelAnimationFrame = clearTimeout;
global.IS_REACT_ACT_ENVIRONMENT = true;
const React = require('react');
const { act } = React;
const { createRoot } = require('react-dom/client');
const CmsView = require(cmsOutput).default;
const ContentView = require(contentOutput).default;

// A fresh container per mount: a root unmounted by one test never shares its node with the next.
const container = () => {
  document.body.replaceChildren();
  const element = document.createElement('div');
  document.body.append(element);
  return element;
};
// One task boundary: the stubbed bridge settles in microtasks, so its results land before the next task.
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
const type = (input, text) =>
  act(async () => {
    Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(input, text);
    input.dispatchEvent(new window.Event('input', { bubbles: true }));
  });
const button = () => document.querySelector('button.cms-open-code');
const press = () =>
  act(async () => {
    button().dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    await settle();
  });

// The CMS bridge: reads answer from `data`, writes wait in `writes` for the test to answer.
function cmsBridge(data) {
  const writes = [];
  window.avb = {
    readCms: async () => ({ data }),
    cmsMeta: async () => ({ meta: {} }),
    writeCms: (payload) => new Promise((resolve, reject) => writes.push({ payload, resolve, reject })),
    onCmsChanged: () => () => {},
  };
  return writes;
}

async function mountCms(rel, data, { offered = true } = {}) {
  const writes = cmsBridge(data);
  const opened = [];
  const toasts = [];
  const root = createRoot(container());
  await act(async () => {
    root.render(
      React.createElement(CmsView, {
        project: { path: '/project' },
        rel,
        showToast: (message, kind) => toasts.push({ message, kind }),
        ...(offered ? { onOpenAsCode: (file) => opened.push({ file, writesAnswered: writes.filter((write) => write.answered).length }) } : {}),
      }),
    );
    await settle();
  });
  return { root, writes, opened, toasts };
}

const SITE = { siteName: 'Lumos Framework', siteDescription: 'A framework', siteUrl: 'https://example.com', siteLocale: 'en-US' };

test('a constants module opens as its file, after the waiting edit is written', async () => {
  const state = await mountCms('consts.ts#*general', SITE);
  try {
    assert.equal(button().getAttribute('aria-label'), 'Open as code');
    assert.equal(button().getAttribute('data-tooltip'), 'Open as code');
    await type(document.querySelector('.cms-field input'), 'Renamed site');
    await press();
    assert.equal(state.writes.length, 1, 'the press writes the waiting edit at once, without waiting for the save delay');
    assert.equal(state.writes[0].payload.rel, 'consts.ts#*general');
    assert.equal(state.writes[0].payload.data.siteName, 'Renamed site');
    assert.deepEqual(state.opened, [], 'nothing opens while the edit is on its way to disk');
    assert.equal(button().disabled, true, 'a second press cannot open the file twice');
    state.writes[0].answered = true;
    await act(async () => {
      state.writes[0].resolve({ ok: true });
      await settle();
    });
    assert.deepEqual(state.opened, [{ file: 'src/consts.ts', writesAnswered: 1 }]);
    assert.equal(button().disabled, false);
  } finally {
    await act(async () => state.root.unmount());
  }
});

test('a failed write leaves the file closed and says so in a toast', async () => {
  const state = await mountCms('consts.ts#*general', SITE);
  try {
    await type(document.querySelector('.cms-field input'), 'Unsaved');
    await press();
    await act(async () => {
      // The preload rejects a write the disk refused.
      state.writes[0].reject(new Error('The disk is full'));
      await settle();
    });
    assert.deepEqual(state.opened, []);
    assert.deepEqual(state.toasts, [{ message: 'The disk is full', kind: 'error' }], 'the failure is reported in a toast');
    assert.equal(button().disabled, false);
  } finally {
    await act(async () => state.root.unmount());
  }
});

test('every kind of data file opens as the file itself', async () => {
  const cases = [
    { rel: 'consts.ts#CAMPUSES', data: [{ name: 'North' }], file: 'src/consts.ts' },
    { rel: 'data/links.json', data: [{ label: 'Home', href: '/' }], file: 'src/data/links.json' },
    { rel: 'data/team.yaml', data: [{ name: 'Ada' }], file: 'src/data/team.yaml' },
    { rel: 'data/settings.toml', data: { theme: 'dark' }, file: 'src/data/settings.toml' },
  ];
  for (const { rel, data, file } of cases) {
    const state = await mountCms(rel, data);
    try {
      assert.ok(button(), `${rel}: the button is drawn`);
      await press();
      assert.equal(state.writes.length, 0, `${rel}: nothing waits, so nothing is written`);
      assert.deepEqual(
        state.opened.map((entry) => entry.file),
        [file],
        rel,
      );
    } finally {
      await act(async () => state.root.unmount());
    }
  }
});

test('where the host does not offer it (no Files panel, or Studio), no button is drawn', async () => {
  const state = await mountCms('consts.ts#*general', SITE, { offered: false });
  try {
    assert.ok(document.querySelector('.cms-field'), 'the form itself is drawn');
    assert.equal(button() ?? undefined, undefined);
  } finally {
    await act(async () => state.root.unmount());
  }
});

// The content bridge: one collection of the given entries; writes wait for the test to answer.
function contentBridge(entries) {
  const writes = [];
  window.avb = {
    contentEntries: async () => ({
      entries,
      readOnly: false,
      collection: { name: 'blog', editable: true, schema: { type: 'object', properties: { title: { type: 'string' } }, required: ['title'] } },
    }),
    validateContentEntry: async () => ({ issues: [] }),
    writeContentEntry: (payload) => new Promise((resolve) => writes.push({ payload, resolve })),
    onCmsChanged: () => () => {},
  };
  return writes;
}

async function mountContent(entries, { offered = true } = {}) {
  const writes = contentBridge(entries);
  const opened = [];
  const root = createRoot(container());
  await act(async () => {
    root.render(
      React.createElement(ContentView, {
        project: { path: '/project' },
        name: 'blog',
        hidden: false,
        ...(offered ? { onOpenAsCode: (file) => opened.push(file) } : {}),
      }),
    );
    await settle();
  });
  return { root, writes, opened };
}

const entry = (id, file, format) => ({ id, file, format, locator: [], data: { title: id }, title: id });

test('a content entry opens as its own file, after the waiting edit is written', async () => {
  const state = await mountContent([entry('hello', 'src/content/blog/hello.md', 'markdown')]);
  try {
    assert.ok(button());
    await type(document.querySelector('.cms-field input'), 'Hello again');
    await press();
    assert.equal(state.writes.length, 1, 'the press writes the waiting edit at once');
    assert.equal(state.writes[0].payload.entry.file, 'src/content/blog/hello.md');
    assert.deepEqual(state.opened, [], 'nothing opens while the edit is on its way to disk');
    await act(async () => {
      state.writes[0].resolve({ ok: true, changed: true });
      await settle();
    });
    assert.deepEqual(state.opened, ['src/content/blog/hello.md']);
  } finally {
    await act(async () => state.root.unmount());
  }
});

test('a JSON entry with nothing waiting opens at once; without the offer there is no button', async () => {
  const offered = await mountContent([entry('one', 'src/content/blog/one.json', 'json')]);
  try {
    await press();
    assert.equal(offered.writes.length, 0);
    assert.deepEqual(offered.opened, ['src/content/blog/one.json']);
  } finally {
    await act(async () => offered.root.unmount());
  }
  const withheld = await mountContent([entry('one', 'src/content/blog/one.json', 'json')], { offered: false });
  try {
    assert.ok(document.querySelector('.cms-field'));
    assert.equal(button() ?? undefined, undefined);
  } finally {
    await act(async () => withheld.root.unmount());
  }
});
