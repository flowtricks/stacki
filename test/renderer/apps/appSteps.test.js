// Goal: an app's `history.step` (src/features/apps/appSteps.ts, docs/apps.md
// "Undo steps") makes one undo step of several changes, as the issue asked:
// - every file change and project-scope storage write inside a step is ONE undo
//   step: undo puts back the files and the stored values together, redo makes
//   them again, and the app hears the put-back values as `origin: 'other'`;
// - a burst of steps with one `merge` key folds into one step under the editor's
//   own burst rule (recordCommand, the rule ⌘Z already uses), and the folded step
//   undoes every path any of them touched; a different key, an edit in between
//   or a pause past the window starts a new step;
// - a step is all or nothing: a refused change, a thrown run, an abort, too many
//   paths or a frame that goes mid-step put back what the step had changed, and
//   no undo step is left;
// - steps do not nest, page edits wait for the step, `history.end` needs a step;
// - outside a step nothing changed: each files.write is its own step and a bare
//   project storage.set is not undoable;
// - the params of `history.begin` and `history.end` are parsed, every bad shape
//   refused as bad-params;
// - the SDK's `stacki.history.step` sends begin and end around the app's
//   function, answers `{ applied, value }`, and rethrows a run's error after the
//   step is put back.
// Method: one esbuild bundle (so the step module's state is shared) of the real
// dispatcher, Desktop's file host and step recorder, the editor's history rule
// and the real file store (electron/project/appFilesStore.ts) writing to a
// temporary project folder, reached through a fake `window.avb.appFiles` as main
// would answer it. Storage is an in-memory store that records each write's
// writer. The history is a plain AppHistory driven by recordCommand with a
// test clock; undo and redo pop and run its entries as the editor does. The SDK
// runs in a JSDOM iframe whose posts are answered by the same dispatcher.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const esbuild = require('esbuild');
const { JSDOM } = require('jsdom');
const { ROOT, repoPath } = require('../../helpers/sources');

const directory = repoPath('node_modules/.stacki-test/app-steps');
fs.mkdirSync(directory, { recursive: true });
const outfile = path.join(directory, 'bundle.cjs');
esbuild.buildSync({
  stdin: {
    contents: [
      "export { answerAppMessage, inFlightCounter, able } from './src/features/apps/appRpcHost';",
      "export { abandonAppStep, forgetAppStep } from './src/features/apps/appSteps';",
      "export { recordCommand, EDIT_COALESCE_WINDOW_MS } from './src/app/model/editSteps';",
      "export { desktopAppFiles, desktopAppStepRecorder } from './src/app/shell/desktopAppAccess';",
      "export { runAppFileOperation, createAppFileBudget } from './electron/project/appFilesStore';",
      "export { appSdkSource } from './shared/properties/appSdk';",
      "export { ADMIN_VIEW } from './shared/properties/projectRoles';",
      "export { APP_FILE_LIMITS } from './shared/properties/appFiles';",
    ].join('\n'),
    resolveDir: ROOT,
    loader: 'ts',
  },
  outfile,
  bundle: true,
  format: 'cjs',
  platform: 'node',
  external: ['react', 'react-dom', 'react/jsx-runtime', 'electron'],
  loader: { '.css': 'empty' },
  logLevel: 'silent',
});
const apps = require(outfile);

const APP_ID = 'tokens';
const APPLIED = { applied: true };

function summary() {
  return {
    manifest: {
      manifestVersion: 1,
      id: APP_ID,
      name: 'Tokens',
      version: '1.0.0',
      description: '',
      icon: undefined,
      entry: 'index.html',
      window: { mode: 'popup', widthPx: undefined, heightPx: undefined },
      source: undefined,
      authorGitHub: undefined,
    },
    lock: {
      id: APP_ID,
      version: '1.0.0',
      sha256: 'a'.repeat(64),
      installedAt: '2026-11-10T00:00:00Z',
      source: { kind: 'file', fileName: 'a.zip' },
      update: undefined,
    },
  };
}

// A project folder, Desktop's file host over the real store, an in-memory storage, and the history.
function world() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-app-steps-'));
  fs.mkdirSync(path.join(root, 'src', 'styles'), { recursive: true });
  fs.writeFileSync(path.join(root, 'src', 'styles', 'tokens.css'), ':root { --radius: 4px; }\n');
  fs.writeFileSync(path.join(root, 'package.json'), '{}\n');
  const budget = apps.createAppFileBudget(() => Date.now());
  global.window = {
    avb: {
      appFiles: async (input) =>
        apps.runAppFileOperation(input.projectPath, input.id, input.operation, { budget, writeFile: (absolute, bytes) => fs.writeFileSync(absolute, bytes) }),
    },
  };
  const clock = { nowMs: 10_000 };
  const history = { past: [], future: [], lastPush: 0, lastKey: undefined };
  const toasts = [];
  const appRef = {
    current: {
      project: { path: root },
      pushCommand: (command) => apps.recordCommand({ current: history }, command, clock.nowMs),
      showToast: (message) => toasts.push(message),
    },
  };
  const translateRef = { current: (key) => key };
  const stored = new Map();
  const writes = [];
  const pageEdits = [];
  const storage = {
    writer: 'window',
    get: async (_appId, scope, key) => stored.get(`${scope}:${key}`),
    set: async (_appId, scope, key, value, writer) => {
      writes.push({ scope, key, value, writer });
      if (key.startsWith('refused')) {
        return { applied: false, reason: 'An app keeps at most 4 MiB in one scope' };
      }
      if (value === undefined) {
        stored.delete(`${scope}:${key}`);
      } else {
        stored.set(`${scope}:${key}`, value);
      }
      return APPLIED;
    },
    keys: async () => [],
    watch: () => () => undefined,
  };
  const host = {
    kind: 'desktop',
    storage,
    files: apps.desktopAppFiles(appRef, translateRef),
    recordStep: apps.desktopAppStepRecorder(appRef, translateRef),
    attributes: apps.able({
      set: async (...args) => {
        pageEdits.push(args);
        return APPLIED;
      },
      remove: async () => APPLIED,
    }),
    history: apps.able({ undo: async () => APPLIED, redo: async () => APPLIED }),
  };
  const session = { app: summary(), subscriptions: new Set(), ...apps.inFlightCounter() };
  const context = { host, role: () => apps.ADMIN_VIEW, setOverlay: () => undefined };
  let nextId = 1;
  const call = async (method, params) => {
    const answer = await apps.answerAppMessage(session, { stacki: 'app', v: 1, id: nextId++, method, params }, context);
    return answer.ok ? answer.value : answer.error;
  };
  const file = (relative) => {
    const absolute = path.join(root, ...relative.split('/'));
    return fs.existsSync(absolute) ? fs.readFileSync(absolute, 'utf8') : undefined;
  };
  // Undo and redo as the editor runs them: the newest entry, its own undo or redo, then moved across.
  const undo = async () => {
    const entry = history.past.pop();
    assert.ok(entry, 'there is a step to undo');
    await entry.undo();
    history.future.push(entry);
  };
  const redo = async () => {
    const entry = history.future.pop();
    assert.ok(entry, 'there is a step to redo');
    await entry.redo();
    history.past.push(entry);
  };
  return { root, history, clock, toasts, stored, writes, pageEdits, session, context, call, file, undo, redo };
}

const ORIGINAL = ':root { --radius: 4px; }\n';

test('a step of two files and a project value is one undo step; undo puts all back, redo makes all again', async () => {
  const site = world();
  site.stored.set('project:settings', '{"radius":4}');
  assert.deepEqual(await site.call('history.begin', { label: 'Update tokens' }), APPLIED);
  assert.equal((await site.call('storage.set', { key: 'settings', value: '{"radius":8}' })).applied, true);
  assert.equal((await site.call('files.write', { path: 'src/styles/tokens.css', content: ':root { --radius: 8px; }\n' })).applied, true);
  assert.equal((await site.call('files.write', { path: 'src/styles/theme.css', content: '.card { border-radius: var(--radius); }\n' })).applied, true);
  assert.equal(site.history.past.length, 0, 'nothing is recorded while the step is open');
  assert.deepEqual(await site.call('history.end', { outcome: 'commit' }), APPLIED);
  assert.equal(site.history.past.length, 1, 'one undo step for the whole change');
  assert.equal(site.history.past[0].label, 'Update tokens');

  await site.undo();
  assert.equal(site.file('src/styles/tokens.css'), ORIGINAL, 'the edited file is as it was');
  assert.equal(site.file('src/styles/theme.css'), undefined, 'the created file is gone');
  assert.equal(site.stored.get('project:settings'), '{"radius":4}', 'the stored setting moved back with the files');
  assert.equal(site.writes.at(-1).writer, 'history', 'the put-back value is written as the history, heard by the app as other');

  await site.redo();
  assert.equal(site.file('src/styles/tokens.css'), ':root { --radius: 8px; }\n');
  assert.equal(site.file('src/styles/theme.css'), '.card { border-radius: var(--radius); }\n');
  assert.equal(site.stored.get('project:settings'), '{"radius":8}');
});

test('a value that was unset before the step is removed again by undo; local values never join a step', async () => {
  const site = world();
  await site.call('history.begin', { label: 'First settings' });
  await site.call('storage.set', { key: 'settings', value: 'a' });
  await site.call('storage.set', { key: 'draft', value: 'local only', scope: 'local' });
  await site.call('history.end', { outcome: 'commit' });
  await site.undo();
  assert.equal(site.stored.has('project:settings'), false, 'unset before, unset after undo');
  assert.equal(site.stored.get('local:draft'), 'local only', 'a local value is this person’s, not the project’s: undo leaves it');
});

test('outside a step nothing changed: each files.write is its own undo step, a bare project storage.set is not undoable', async () => {
  const site = world();
  await site.call('files.write', { path: 'src/styles/tokens.css', content: 'a\n', label: 'Write tokens' });
  await site.call('files.write', { path: 'src/styles/theme.css', content: 'b\n', label: 'Write tokens' });
  await site.call('storage.set', { key: 'settings', value: 'x' });
  assert.deepEqual(
    site.history.past.map((entry) => entry.label),
    ['Write tokens', 'Write tokens'],
  );
  await site.undo();
  assert.equal(site.file('src/styles/theme.css'), undefined);
  assert.equal(site.file('src/styles/tokens.css'), 'a\n', 'one undo reverts only the last write, as before');
  assert.equal(site.stored.get('project:settings'), 'x', 'storage outside a step stays out of undo');
  assert.equal(site.writes.at(-1).writer, 'app');
});

// A drag: steps with one merge key, a few ms apart, as a slider sends them.
async function dragStep(site, value, merge = 'radius', extraPath = undefined) {
  await site.call('history.begin', { label: 'Radius', merge });
  await site.call('storage.set', { key: 'settings', value: String(value) });
  await site.call('files.write', { path: 'src/styles/tokens.css', content: `:root { --radius: ${value}px; }\n` });
  if (extraPath !== undefined) {
    await site.call('files.write', { path: extraPath, content: `${value}\n` });
  }
  const ended = await site.call('history.end', { outcome: 'commit' });
  site.clock.nowMs += 50;
  return ended;
}

test('a burst of steps with one merge key is one undo step, and its undo puts back every path any of them touched', async () => {
  const site = world();
  site.stored.set('project:settings', '4');
  for (const value of [5, 6, 7]) {
    await dragStep(site, value);
  }
  await dragStep(site, 8, 'radius', 'src/styles/late.css'); // A path only the last step of the burst touched.
  assert.equal(site.history.past.length, 1, 'the whole drag is one step');
  await site.undo();
  assert.equal(site.file('src/styles/tokens.css'), ORIGINAL);
  assert.equal(site.file('src/styles/late.css'), undefined, 'the folded step knows the later step’s paths too');
  assert.equal(site.stored.get('project:settings'), '4');
  await site.redo();
  assert.equal(site.file('src/styles/tokens.css'), ':root { --radius: 8px; }\n');
  assert.equal(site.file('src/styles/late.css'), '8\n');
  assert.equal(site.stored.get('project:settings'), '8');
});

test('a different merge key, an edit in between or a pause past the window starts a new step', async () => {
  const site = world();
  await dragStep(site, 5, 'radius');
  await dragStep(site, 6, 'spacing');
  assert.equal(site.history.past.length, 2, 'another key is another step');

  await dragStep(site, 7, 'spacing');
  assert.equal(site.history.past.length, 2, 'the same key folds');
  apps.recordCommand({ current: site.history }, { label: 'Person’s edit', undo: () => undefined, redo: () => undefined }, site.clock.nowMs);
  await dragStep(site, 8, 'spacing');
  assert.equal(site.history.past.length, 4, 'an edit in between ends the burst');

  site.clock.nowMs += apps.EDIT_COALESCE_WINDOW_MS;
  await dragStep(site, 9, 'spacing');
  assert.equal(site.history.past.length, 5, 'a pause past the window ends the burst');

  await site.undo();
  assert.equal(site.file('src/styles/tokens.css'), ':root { --radius: 8px; }\n', 'undoing the last step leaves the one before');
});

test('a refused change fails the step: commit puts back what it changed, says why, and records nothing', async () => {
  const site = world();
  site.stored.set('project:settings', 'before');
  await site.call('history.begin', { label: 'Update tokens' });
  await site.call('storage.set', { key: 'settings', value: 'after' });
  await site.call('files.write', { path: 'src/styles/tokens.css', content: 'changed\n' });
  const refused = await site.call('files.write', { path: 'package.json', content: '{"scripts":{}}\n' });
  assert.equal(refused.code, 'failed', 'a file that runs code is refused, as always');
  const later = await site.call('files.write', { path: 'src/styles/theme.css', content: 'never\n' });
  assert.equal(later.applied, false, 'a failed step refuses its later changes');
  assert.match(later.reason, /earlier change in this step failed/);
  const ended = await site.call('history.end', { outcome: 'commit' });
  assert.equal(ended.applied, false);
  assert.equal(ended.reason, refused.message, 'the step answers the first failure');
  assert.equal(site.file('src/styles/tokens.css'), ORIGINAL, 'the change before the failure is put back');
  assert.equal(site.file('src/styles/theme.css'), undefined);
  assert.equal(site.stored.get('project:settings'), 'before');
  assert.equal(site.history.past.length, 0, 'no undo step for a step that did not happen');
});

test('a refused storage write fails the step too', async () => {
  const site = world();
  await site.call('history.begin', { label: 'Update tokens' });
  await site.call('files.write', { path: 'src/styles/tokens.css', content: 'changed\n' });
  assert.equal((await site.call('storage.set', { key: 'refused-key', value: 'x' })).applied, false);
  assert.equal((await site.call('history.end', { outcome: 'commit' })).applied, false);
  assert.equal(site.file('src/styles/tokens.css'), ORIGINAL);
});

test('abort puts back everything and records nothing', async () => {
  const site = world();
  await site.call('history.begin', { label: 'Try' });
  await site.call('files.write', { path: 'src/styles/tokens.css', content: 'changed\n' });
  await site.call('storage.set', { key: 'settings', value: 'x' });
  assert.deepEqual(await site.call('history.end', { outcome: 'abort' }), APPLIED);
  assert.equal(site.file('src/styles/tokens.css'), ORIGINAL);
  assert.equal(site.stored.has('project:settings'), false);
  assert.equal(site.history.past.length, 0);
});

test('a step past the paths one undo step restores answers an error and puts everything back', async () => {
  const site = world();
  const max = apps.APP_FILE_LIMITS.restorePathsMax;
  await site.call('history.begin', { label: 'Generate' });
  for (let index = 0; index < max; index += 1) {
    assert.equal((await site.call('files.write', { path: `src/styles/f${index}.css`, content: 'x\n' })).applied, true);
  }
  const over = await site.call('files.write', { path: 'src/styles/over.css', content: 'x\n' });
  assert.equal(over.applied, false);
  assert.match(over.reason, new RegExp(`at most ${max} paths`));
  assert.equal(site.file('src/styles/over.css'), undefined, 'the change past the bound is put back at once');
  const ended = await site.call('history.end', { outcome: 'commit' });
  assert.equal(ended.applied, false);
  assert.equal(site.file('src/styles/f0.css'), undefined, 'every change of the step is put back');
  assert.equal(site.file(`src/styles/f${max - 1}.css`), undefined);
  assert.equal(site.history.past.length, 0);
});

test('steps do not nest, end needs a begin, and page edits and the app’s own undo wait for the step', async () => {
  const site = world();
  assert.equal((await site.call('history.end', { outcome: 'commit' })).code, 'failed', 'no step is open');
  await site.call('history.begin', { label: 'Outer' });
  const nested = await site.call('history.begin', { label: 'Inner' });
  assert.equal(nested.code, 'failed');
  assert.match(nested.message, /does not nest/);
  const edit = await site.call('node.setAttribute', { nodeId: 'n1', name: 'data-x', value: '1' });
  assert.equal(edit.applied, false);
  assert.equal(site.pageEdits.length, 0, 'the page edit did not run');
  assert.equal((await site.call('history.undo')).applied, false);
  await site.call('history.end', { outcome: 'commit' });
  assert.equal((await site.call('node.setAttribute', { nodeId: 'n1', name: 'data-x', value: '1' })).applied, true, 'after the step, edits run');
});

test('a frame that goes mid-step has the step put back; a closing project forgets it without a write', async () => {
  const site = world();
  await site.call('history.begin', { label: 'Half' });
  await site.call('files.write', { path: 'src/styles/tokens.css', content: 'changed\n' });
  await apps.abandonAppStep(site.session);
  assert.equal(site.file('src/styles/tokens.css'), ORIGINAL);
  assert.equal(site.history.past.length, 0);

  await site.call('history.begin', { label: 'Half' });
  await site.call('files.write', { path: 'src/styles/tokens.css', content: 'changed\n' });
  apps.forgetAppStep(site.session);
  assert.equal(site.file('src/styles/tokens.css'), 'changed\n', 'no write lands in what may already be the next project');
  assert.equal((await site.call('history.begin', { label: 'Next' })).applied, true, 'a new step can open');
});

test('history.begin and history.end refuse every bad shape as bad-params', async () => {
  const site = world();
  const bad = [
    ['history.begin', undefined],
    ['history.begin', {}],
    ['history.begin', { label: '' }],
    ['history.begin', { label: '   ' }],
    ['history.begin', { label: 7 }],
    ['history.begin', { label: 'x'.repeat(61) }],
    ['history.begin', { label: 'two\nlines' }],
    ['history.begin', { label: 'Ok', merge: '' }],
    ['history.begin', { label: 'Ok', merge: 3 }],
    ['history.begin', { label: 'Ok', merge: 'has space' }],
    ['history.begin', { label: 'Ok', merge: 'k'.repeat(65) }],
    ['history.end', undefined],
    ['history.end', {}],
    ['history.end', { outcome: 'keep' }],
  ];
  for (const [method, params] of bad) {
    assert.equal((await site.call(method, params)).code, 'bad-params', `${method} ${JSON.stringify(params)}`);
  }
  assert.deepEqual(await site.call('history.begin', { label: 'Ok', merge: 'radius-slider/2:x.y_z' }), APPLIED, 'a key of the allowed characters passes');
  assert.deepEqual(await site.call('history.end', { outcome: 'abort' }), APPLIED);
});

// The SDK in a JSDOM iframe, each post answered by the dispatcher of `site`.
function sdkFrame(site) {
  const dom = new JSDOM('', { url: 'http://localhost', runScripts: 'outside-only' });
  const frame = dom.window.document.createElement('iframe');
  dom.window.document.body.append(frame);
  const child = frame.contentWindow;
  const posts = [];
  dom.window.addEventListener('message', async (event) => {
    if (event.data?.stacki !== 'app') {
      return;
    }
    posts.push(event.data);
    const answer = await apps.answerAppMessage(site.session, event.data, site.context);
    child.dispatchEvent(new child.MessageEvent('message', { data: answer, source: dom.window }));
  });
  child.eval(apps.appSdkSource());
  return { child, posts };
}

test('the SDK’s history.step wraps the run in begin and end, answers its value, and rethrows after putting back', async () => {
  const site = world();
  const { child, posts } = sdkFrame(site);
  const stacki = child.stacki;
  const done = await stacki.history.step(
    'Update tokens',
    async () => {
      await stacki.files.write({ path: 'src/styles/tokens.css', content: 'one\n' });
      await stacki.storage.set({ key: 'settings', value: 'one' });
      return 'written';
    },
    { merge: 'radius' },
  );
  assert.deepEqual(JSON.parse(JSON.stringify(done)), { applied: true, value: 'written' });
  assert.deepEqual(JSON.parse(JSON.stringify(posts.filter((post) => post.method.startsWith('history.')).map((post) => [post.method, post.params]))), [
    ['history.begin', { label: 'Update tokens', merge: 'radius' }],
    ['history.end', { outcome: 'commit' }],
  ]);
  assert.equal(site.history.past.length, 1);

  await assert.rejects(
    stacki.history.step('Broken', async () => {
      await stacki.files.write({ path: 'src/styles/tokens.css', content: 'two\n' });
      throw new Error('the app broke');
    }),
    /the app broke/,
  );
  assert.equal(site.file('src/styles/tokens.css'), 'one\n', 'the thrown step is put back');
  assert.equal(posts.at(-1).params.outcome, 'abort');

  const failed = await stacki.history.step('Refused', async () => {
    await stacki.files.write({ path: 'src/styles/tokens.css', content: 'three\n' });
    await stacki.files.delete({ path: 'src/styles/missing.css' }); // Answers applied: false; the app goes on.
  });
  assert.equal(failed.applied, false, 'a step whose change failed answers why instead of a value');
  assert.match(failed.reason, /does not exist/);
  assert.equal(site.file('src/styles/tokens.css'), 'one\n', 'and is put back');
  assert.equal(site.history.past.length, 1);
});
