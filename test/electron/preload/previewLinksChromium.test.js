// Goal: in the interactive preview the page has the first word on a click. A site's own gallery script, wherever it
// listens (the link, the document, the window) and whenever it was added, gets the browser's own click on an image link
// and keeps it by cancelling it; nothing else opens (flowtricks/stacki#188). Only a click the page leaves alone is
// placed: a file, a download route or a link off the site opens in a new tab, a page link is followed (in the static
// demo, under its base), and a link within the page or a `mailto:` is the browser's. A handler that stops the click
// without cancelling it, a click made from inside another, a modifier, another target and Astro's <ClientRouter /> change
// none of that; the frame never leaves the site, the editor's window never moves, and no listener or attribute stays.
//
//   node test/electron/preload/previewLinksChromium.test.js
//
// Method: run under the Electron binary, since a trusted click, the order of its listeners, what the browser does after
// them and the Navigation API exist only in a real browser. A local server serves a host page with one frame. The frame
// runs the real client of each place the preview exists: Studio's (previewClient.ts with a silent hot client), the
// static demo's (the same with staticHot.ts, its pages under /demo/site/) and Desktop's preload with main's own
// keepPreviewsOnSite. Every case loads the page afresh and clicks with real input events. Tabs are read from Electron's
// window-open handler, so one the browser opens itself counts too, and are refused, so nothing opens. Waits are on
// state; before a case is read, a request from the frame makes a round trip, so whatever the click started is on record.
// The router is a stand-in with the conditions of ClientRouter.astro's own click listener.
const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { build } = require('esbuild');
const { repoPath } = require('../../helpers/sources.js');
const { runElectronProbe } = require('../../helpers/electronProbe.js');
const { removeFolder } = require('../../helpers/removeFolder.ts');

const FRAME_OFFSET_PX = 10;
const IMAGE = '/assets/image.svg';
const ABOUT = '/about';
// Where each preview serves its home page, and the base the host tells the frame.
const PLACES = {
  studio: { home: '/', base: '' },
  demo: { home: '/demo/site/', base: '/demo/site' },
  desktop: { home: '/', base: undefined },
};
const FOLLOWED = { studio: '/about', demo: '/demo/site/about/', desktop: '/about' };

// --- The site ------------------------------------------------------------------------------------

// `opens` stands for the gallery's dialog. `setup` runs in the page just before the click, so its listeners are the
// last ones added. `tabs`, `at` and `opened` are what the case expects; `at` defaults to the home page.
const GALLERY_CASES = [
  { name: 'a gallery handler on the link', link: { href: IMAGE }, setup: "link.addEventListener('click', take)", opened: 1 },
  { name: 'a gallery handler on the document', link: { href: IMAGE }, setup: "document.addEventListener('click', take)", opened: 1 },
  { name: 'a gallery handler on the window', link: { href: IMAGE }, setup: "window.addEventListener('click', take)", opened: 1 },
  { name: 'a gallery handler that returns false', link: { href: IMAGE }, setup: 'link.onclick = () => { opens(); return false; }', opened: 1 },
  {
    name: 'a gallery handler that stops the click as well',
    link: { href: IMAGE },
    setup: "link.addEventListener('click', (event) => { event.stopImmediatePropagation(); take(event); })",
    opened: 1,
  },
  { name: 'a gallery on a page link', link: { href: ABOUT }, setup: "link.addEventListener('click', take)", opened: 1 },
];

// Every way a click can be left alone: untouched, and stopped at each place without being cancelled.
const LEFT_ALONE = [
  ['untouched', ''],
  ['stopped on the link', "link.addEventListener('click', (event) => event.stopPropagation())"],
  ['stopped at once on the link', "link.addEventListener('click', (event) => event.stopImmediatePropagation())"],
  ['stopped on the way down', "document.addEventListener('click', (event) => event.stopPropagation(), true)"],
];

const STUDIO_CASES = [
  ...GALLERY_CASES,
  ...LEFT_ALONE.flatMap(([how, setup]) => [
    { name: `an image link, ${how}`, link: { href: IMAGE }, setup, tabs: [IMAGE] },
    { name: `a download link, ${how}`, link: { href: ABOUT, download: '' }, setup, tabs: [ABOUT] },
    { name: `a download route the server sends off the site, ${how}`, link: { href: '/download/mac' }, setup, tabs: ['/download/mac'] },
    { name: `a link off the site, ${how}`, link: { href: 'OFFSITE/page' }, setup, tabs: ['OFFSITE/page'] },
    { name: `an image link for a new window, ${how}`, link: { href: IMAGE, target: '_blank' }, setup, tabs: [IMAGE] },
    { name: `an image link for the whole window, ${how}`, link: { href: IMAGE, target: '_top' }, setup, tabs: [IMAGE] },
    { name: `a page link, ${how}`, link: { href: ABOUT }, setup, at: 'about' },
    { name: `a link within the page, ${how}`, link: { href: '#pricing' }, setup, hash: '#pricing' },
    { name: `a mail link, ${how}`, link: { href: 'mailto:hello@example.com' }, setup },
  ]),
  { name: 'an image link with a modifier', link: { href: IMAGE }, modifiers: ['shift'], tabs: [IMAGE] },
  {
    name: 'an image link with a modifier, taken by the page',
    link: { href: IMAGE },
    modifiers: ['shift'],
    setup: "link.addEventListener('click', take)",
    opened: 1,
  },
  { name: 'an image link with the middle button', link: { href: IMAGE }, button: 'middle', tabs: [IMAGE] },
  {
    name: 'a click made from inside a click the page took',
    link: { href: ABOUT },
    setup: "link.addEventListener('click', (event) => { event.preventDefault(); other.click(); })",
    tabs: ['/assets/other.svg'],
  },
  {
    name: 'a click made from inside a click nobody took',
    link: { href: IMAGE },
    setup: "window.addEventListener('click', (event) => { if (link.contains(event.target)) { other.click(); } })",
    tabs: ['/assets/other.svg', IMAGE],
  },
  {
    name: 'a taken click made from inside a click nobody took',
    link: { href: IMAGE },
    setup: "other.addEventListener('click', take); link.addEventListener('click', () => other.click())",
    opened: 1,
    tabs: [IMAGE],
  },
  { name: 'an image link on a routed page', routed: true, link: { href: IMAGE }, tabs: [IMAGE] },
  { name: 'an image link the page took on a routed page', routed: true, link: { href: IMAGE }, setup: "link.addEventListener('click', take)", opened: 1 },
];
// Studio's own preview leaves a page link to the router; the demo keeps it under the base instead.
const CASES = {
  studio: [...STUDIO_CASES, { name: 'a page link on a routed page', routed: true, link: { href: ABOUT }, swapped: [ABOUT] }],
  demo: [...STUDIO_CASES, { name: 'a page link on a routed page', routed: true, link: { href: ABOUT }, at: 'about' }],
  desktop: [
    ...GALLERY_CASES,
    { name: 'an image link nobody took stays on the site', link: { href: IMAGE }, at: 'image' },
    { name: 'a link off the site nobody took', link: { href: 'OFFSITE/page' }, external: ['OFFSITE/page'] },
    { name: 'a page link', link: { href: ABOUT }, at: 'about' },
  ],
};

const FRAME_HEAD = `<meta charset="utf-8"><style>body { margin: 0; } a { display: block; height: 60px; }</style>
<script>
  // First on the page: what the page sees of each click, how many click listeners its window has, how each tab opened.
  window.seen = []; window.dialogs = 0; window.swapped = []; window.opens = () => { window.dialogs += 1; };
  window.take = (event) => { if (event.target.closest('a')) { event.preventDefault(); window.opens(); } };
  window.pressesBeside = 0;
  window.clickListeners = 0; window.tabsOpened = []; window.sitePagesHeard = false;
  const add = window.addEventListener, remove = window.removeEventListener, open = window.open;
  window.addEventListener = function (type, ...rest) { if (type === 'click') { window.clickListeners += 1; } return add.call(window, type, ...rest); };
  window.removeEventListener = function (type, ...rest) { if (type === 'click') { window.clickListeners -= 1; } return remove.call(window, type, ...rest); };
  window.open = function (...rest) { window.tabsOpened.push({ active: navigator.userActivation.isActive, during: window.event?.type }); return open.apply(window, rest); };
  for (const type of ['click', 'auxclick']) {
    add.call(window, type, (event) => {
      if (event.target.closest('a')) { window.seen.push({ trusted: event.isTrusted, cancelled: event.defaultPrevented }); } else { window.pressesBeside += 1; }
    }, true);
  }
</script>`;
// The conditions of the click listener in astro/components/ClientRouter.astro.
const ROUTER = `<meta name="astro-view-transitions-enabled" content="true"><script>
  document.addEventListener('click', (event) => {
    const link = event.target instanceof Element ? event.target.closest('a, area') : null;
    if (link === null || link.dataset.astroReload !== undefined || link.hasAttribute('download') || !link.href) { return; }
    if (link.target && link.target !== '_self') { return; }
    if (new URL(link.href).origin !== location.origin || event.metaKey || event.ctrlKey || event.shiftKey || event.defaultPrevented) { return; }
    event.preventDefault();
    window.swapped.push(link.getAttribute('href'));
  });
</script>`;

// --- The probe: Electron's main process ---------------------------------------------------------

const PROBE = (directory) => `
const { app, BrowserWindow } = require('electron');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { pollUntil } = require(${JSON.stringify(repoPath('test/helpers/waitFor.js'))});
const { openProbeWindow } = require(${JSON.stringify(repoPath('test/helpers/probeWindow.js'))});
const { keepPreviewsOnSite } = require(${JSON.stringify(repoPath('dist/electron/app/previewNavigation.js'))});
const DIRECTORY = ${JSON.stringify(directory)};
const PLACES = ${JSON.stringify(PLACES)};
const CASES = ${JSON.stringify(CASES)};
const OFFSET = ${FRAME_OFFSET_PX};
// Chromium holds back presses on a page it has not drawn yet, for about half a second in a hidden window.
app.commandLine.appendSwitch('allow-pre-commit-input');
app.on('window-all-closed', () => {});

let requests = []; // What the server was asked since the click, the round trip aside.
let current; // The case being served: its place, link and page.
const scripts = {
  studio: '<script type="module" src="/studio.js"></script>',
  demo: '<script type="module" src="/demo/site/stacki-runtime/preview.js"></script>',
  desktop: '<script src="/desktop.js"></script>',
};
function framePage(origin) {
  const attributes = Object.entries(current.link).map(([name, value]) => name + '="' + value.replace('OFFSITE', offsite(origin)) + '"').join(' ');
  return '<!doctype html><html><head>' + ${JSON.stringify(FRAME_HEAD)} + (current.routed ? ${JSON.stringify(ROUTER)} : '') + '</head><body>' +
    '<a id="link" ' + attributes + '><span id="words">The link</span></a><a id="other" href="/assets/other.svg">Another</a><p id="pricing">Pricing</p>' +
    scripts[current.place] + '</body></html>';
}
const offsite = (origin) => origin.replace('127.0.0.1', 'localhost');
function answer(request, response) {
  const origin = 'http://' + request.headers.host;
  const pathname = new URL(request.url, origin).pathname;
  if (pathname !== '/fence') { requests.push(request.method + ' ' + pathname); }
  const send = (type, body) => { response.writeHead(200, { 'content-type': type }); response.end(body); };
  if (pathname === '/host') {
    return send('text/html', '<!doctype html><body style="margin:0"><script>window.received = []; addEventListener("message", (event) => received.push(event.data));</script>' +
      '<iframe id="frame" src="' + PLACES[current.place].home + '#avb-preview" style="position:absolute;left:' + OFFSET + 'px;top:' + OFFSET + 'px;width:600px;height:400px;border:0"></iframe></body>');
  }
  if (pathname === '/studio.js') { return send('text/javascript', fs.readFileSync(path.join(DIRECTORY, 'studio.js'))); }
  if (pathname === '/demo/site/stacki-runtime/preview.js') { return send('text/javascript', fs.readFileSync(path.join(DIRECTORY, 'demo.js'))); }
  if (pathname === '/desktop.js') { return send('text/javascript', fs.readFileSync(path.join(DIRECTORY, 'desktop.js'))); }
  if (pathname === PLACES[current.place].home) { return send('text/html', framePage(origin)); }
  if (pathname === '/download/mac') { response.writeHead(302, { location: offsite(origin) + '/release' }); return response.end(); }
  if (pathname.startsWith('/assets/')) { return send('image/svg+xml', '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"/>'); }
  return send('text/html', '<!doctype html><title>page</title>');
}

app.whenReady().then(async () => {
  const output = { cases: [], error: undefined };
  const server = http.createServer(answer);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const origin = 'http://127.0.0.1:' + server.address().port;
  const plain = (url) => url.replace(origin, '').replace(offsite(origin), 'OFFSITE');
  try {
    for (const [place, cases] of Object.entries(CASES)) {
      const win = openProbeWindow(BrowserWindow, { show: false, width: 700, height: 500, webPreferences: { backgroundThrottling: false } });
      const contents = win.webContents;
      let tabs = [], external = [], left = [];
      contents.setWindowOpenHandler(({ url }) => { tabs.push(plain(url)); return { action: 'deny' }; });
      // A mail link must not reach the person's mail app: the scheme's request is refused, and so is the permission.
      contents.session.setPermissionRequestHandler((_contents, _permission, answerWith) => answerWith(false));
      contents.on('will-frame-navigate', (event) => {
        if (event.isMainFrame && !event.url.startsWith(origin + '/host')) { left.push(plain(event.url)); }
        if (event.url.startsWith('mailto:')) { event.preventDefault(); }
      });
      if (place === 'desktop') { keepPreviewsOnSite(contents, (url) => external.push(plain(url))); }
      const host = (code) => contents.executeJavaScript(code);
      const inFrame = (code) => host('document.getElementById("frame").contentWindow.eval(' + JSON.stringify(code) + ')');
      const reach = async (what, read) => {
        const outcome = await pollUntil({ what, read, until: Boolean, pollIntervalMs: 10, pollCountMax: 1000 });
        if (outcome.kind !== 'reached') { throw new Error(place + ', ' + current.name + ': never reached: ' + what); }
      };
      const middleOf = async (id) => {
        const point = await inFrame('(() => { const box = document.getElementById("' + id + '").getBoundingClientRect(); return { x: Math.round(box.left + box.width / 2), y: Math.round(box.top + box.height / 2) }; })()');
        return { x: point.x + OFFSET, y: point.y + OFFSET };
      };
      const press = (input) => {
        contents.sendInputEvent({ button: 'left', ...input, clickCount: 1, type: 'mouseDown' });
        contents.sendInputEvent({ button: 'left', ...input, clickCount: 1, type: 'mouseUp' });
      };
      for (const spec of cases) {
        current = { ...spec, place };
        try {
          await win.loadURL(origin + '/host');
          await reach('the frame client started', () => host('received.some((message) => message && message.type === "avb:navigated")'));
          await reach('the frame loaded', () => inFrame('document.readyState === "complete"'));
          if (PLACES[place].base !== undefined) {
            await inFrame('window.addEventListener("message", (event) => { if (event.data?.type === "avb:site-pages") { window.sitePagesHeard = true; } }); true');
            await host('document.getElementById("frame").contentWindow.postMessage({ type: "avb:site-pages", base: ' + JSON.stringify(PLACES[place].base) + ', routes: ["/", "/about"] }, "*"); true');
            await reach('the frame has the page list', () => inFrame('window.sitePagesHeard'));
          }
          await inFrame('{ const link = document.getElementById("link"), other = document.getElementById("other"); ' + (spec.setup ?? '') + '; } true');
          const before = await inFrame('({ listeners: window.clickListeners, markup: document.getElementById("link").outerHTML })');
          tabs = []; external = []; left = []; requests = [];
          // Kept on the host, so a page the frame has left can still be asked what it saw.
          await host('window.page = document.getElementById("frame").contentWindow; window.record = { seen: page.seen, tabsOpened: page.tabsOpened, swapped: page.swapped }; true');
          // Chromium drops a press on a page it has not drawn yet, so presses beside the links come first, until one is heard.
          await reach('the page has focus', () => { win.focus(); contents.focus(); return host('document.hasFocus()'); });
          const beside = await middleOf('pricing');
          await reach('the frame hears a press', () => { press(beside); return inFrame('window.pressesBeside > 0'); });
          const input = { ...(await middleOf('words')), button: spec.button ?? 'left', modifiers: spec.modifiers ?? [] };
          press(input);
          await reach('the page saw the click', () => host('window.record.seen.length > 0'));
          const address = () => host('(() => { const at = document.getElementById("frame").contentWindow.location; return at.pathname + at.hash; })()');
          // What the case expects to happen, then a round trip for whatever it does not.
          await pollUntil({ what: 'the expected outcome', pollIntervalMs: 10, pollCountMax: 300, read: async () => ({ at: await address(), tabs: tabs.length, external: external.length }), until: (now) =>
            now.tabs >= (spec.tabs ?? []).length && now.external >= (spec.external ?? []).length &&
            (spec.at === undefined || now.at !== PLACES[place].home + '#avb-preview') && (spec.hash === undefined || now.at.endsWith(spec.hash)) });
          await reach('the new page loaded', () => inFrame('document.readyState === "complete"'));
          await inFrame('fetch("/fence").then((answer) => answer.text()).then(() => new Promise((resolve) => setTimeout(() => resolve(true), 0)))');
          const result = { place, name: spec.name, tabs, external, left, requests: [...requests], at: await address(), ...(await host('window.record')) };
          if (result.at.startsWith(PLACES[place].home + '#')) {
            const after = await inFrame('({ listeners: window.clickListeners, markup: document.getElementById("link").outerHTML, dialogs: window.dialogs })');
            result.dialogs = after.dialogs;
            result.leftBehind = after.listeners - before.listeners;
            result.restored = after.markup === before.markup;
          }
          output.cases.push(result);
        } catch (error) {
          output.cases.push({ place, name: spec.name, error: String((error && error.stack) || error) });
        }
      }
      win.destroy();
    }
  } catch (error) { output.error = String((error && error.stack) || error); }
  console.log(JSON.stringify(output));
  server.close();
  app.quit();
});
`;

// --- The test: Node -----------------------------------------------------------------------------

// Studio's client imports the shared modules from the tree its build generates; here they come from their source, so
// the suite needs no Studio build and cannot read a stale copy.
const sharedFromSource = {
  name: 'shared-from-source',
  setup(builder) {
    builder.onResolve({ filter: /\/vendor\/stacki\// }, (request) =>
      builder.resolve(`./${request.path.slice(request.path.indexOf('/vendor/stacki/') + '/vendor/stacki/'.length)}`, {
        kind: request.kind,
        resolveDir: repoPath('.'),
      }),
    );
  },
};
const hotClient = (contents) => ({
  name: 'hot-client',
  setup(builder) {
    builder.onResolve({ filter: /^\/@vite\/client$/ }, () =>
      contents === undefined ? { path: repoPath('studio/src/features/bake/staticHot.ts') } : { path: 'hot', namespace: 'hot-client' },
    );
    builder.onLoad({ filter: /.*/, namespace: 'hot-client' }, () => ({ contents, loader: 'js' }));
  },
});
// The bridge half of the preload imports electron; a preview frame never runs it.
const noElectron = {
  name: 'no-electron',
  setup(builder) {
    builder.onResolve({ filter: /^electron$/ }, () => ({ path: 'electron', namespace: 'stub' }));
    builder.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({ contents: 'export const contextBridge={},ipcRenderer={},webUtils={};', loader: 'js' }));
  },
};

let output;
let skipped;

before(async () => {
  let electronPath;
  try {
    electronPath = require('electron');
  } catch {
    electronPath = undefined;
  }
  if (typeof electronPath !== 'string') {
    skipped = 'needs the Electron binary';
    return;
  }
  const directory = repoPath('dist/.previewLinksChromium');
  fs.mkdirSync(directory, { recursive: true });
  try {
    const studioClient = repoPath('studio/src/features/preview/previewClient.ts');
    const shared = { bundle: true, platform: 'browser', logLevel: 'silent' };
    await Promise.all([
      build({
        ...shared,
        entryPoints: [studioClient],
        outfile: path.join(directory, 'studio.js'),
        format: 'esm',
        plugins: [sharedFromSource, hotClient('export const createHotContext = () => ({ on() {}, send() {} });')],
      }),
      build({
        ...shared,
        entryPoints: [studioClient],
        outfile: path.join(directory, 'demo.js'),
        format: 'esm',
        plugins: [sharedFromSource, hotClient(undefined)],
      }),
      build({
        ...shared,
        entryPoints: [repoPath('electron/preload/preload.ts')],
        outfile: path.join(directory, 'desktop.js'),
        format: 'iife',
        define: { 'process.isMainFrame': 'false' },
        plugins: [noElectron],
      }),
    ]);
    const probe = path.join(directory, 'probe.js');
    fs.writeFileSync(probe, PROBE(directory));
    const environment = { ...process.env };
    delete environment.ELECTRON_RUN_AS_NODE;
    const run = runElectronProbe(electronPath, [probe], { env: environment, timeoutMs: 240_000 });
    const line = (run.stdout ?? '').split('\n').find((text) => text.startsWith('{"cases"'));
    assert.ok(line !== undefined, `the probe reported\n${run.stderr ?? ''}${run.stdout ?? ''}`);
    output = JSON.parse(line);
  } finally {
    removeFolder(directory);
  }
});

test('the probe ran every case to the end', (context) => {
  if (skipped !== undefined) {
    context.skip(skipped);
    return;
  }
  assert.equal(output.error, undefined);
});

for (const [place, cases] of Object.entries(CASES)) {
  for (const spec of cases) {
    test(`${place}: ${spec.name}`, (context) => {
      if (skipped !== undefined) {
        context.skip(skipped);
        return;
      }
      checkCase(
        place,
        spec,
        output.cases.find((result) => result.place === place && result.name === spec.name),
      );
    });
  }
}

function checkCase(place, spec, result) {
  assert.ok(result !== undefined, 'the case ran');
  assert.equal(result.error, undefined, 'the case ran to its end');
  assert.deepEqual(result.seen[0], { trusted: true, cancelled: false }, "the page sees the browser's own click, not yet cancelled");
  assert.deepEqual(result.tabs, spec.tabs ?? [], 'the tabs opened');
  assert.deepEqual(result.external, spec.external ?? [], 'the links sent to the browser');
  assert.deepEqual(result.swapped, spec.swapped ?? [], "the links the page's router took");
  assert.deepEqual(result.left, [], "the editor's own window never moves");
  const home = PLACES[place].home;
  const places = { about: FOLLOWED[place], image: IMAGE };
  assert.equal(result.at, spec.at === undefined ? `${home}${spec.hash ?? '#avb-preview'}` : places[spec.at], 'where the frame is');
  for (const [index, opened] of result.tabsOpened.entries()) {
    // One click allows one tab: a second, for a click the page made itself, is the browser's to allow or block.
    assert.equal(opened.active, index === 0, "the first tab opens on the person's click");
    assert.match(opened.during, /^(?:click|navigate)$/, 'and inside it, so no browser blocks it');
  }
  if (spec.at === undefined) {
    assert.deepEqual(result.requests, [], 'nothing went to load in the frame');
    assert.equal(result.dialogs, spec.opened ?? 0, "the gallery's dialog");
    assert.equal(result.leftBehind, 0, 'no click listener stays on the window');
    assert.equal(result.restored, true, 'the link is as the page wrote it');
  }
}
