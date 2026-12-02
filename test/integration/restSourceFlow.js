// Goal: see an API (JSON link) become a CMS source in the real app, end to end, with the key out of sight, and keep
// screenshots for a person: the Add source menu, the step after Get sample (lists, fields and their types, the page
// address field), Review changes with the key masked, the done step, the read-only table with Refresh and its
// "last fetched" tooltip, and the stale state after a failed Refresh. Files are read from disk after each step.
//
// Method: a generated fixture project in a temporary directory (the studio fixture site, its packages cloned beside
// it copy-on-write), never the owner's projects. An HTTPS stand-in API runs on 127.0.0.1 with the test CA. The built
// app (`npm run build:runtime`, `npx vite build`) is launched by Playwright's Electron driver with a mock keychain,
// its own user data directory, a hidden window, stand-in `claude` and `codex` commands first on PATH, and
// test/helpers/restFlowNetworkPreload.js, which sends the one name the flow uses to that server and nowhere else
// (the app's safeFetch still checks and pins the address it resolves). No network, no installed browser.
// Outside the gate: `node test/integration/restSourceFlow.js <screenshot directory>`.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const https = require('node:https');
const os = require('node:os');
const path = require('node:path');
const { repoPath } = require('../helpers/sources.js');
const flow = require('./cmsTableFlow.js');
const { _electron: electron } = require(repoPath('studio/node_modules/playwright'));

const KEY = 'sk_flow_31c7_DO_NOT_LEAK';
const NAME = 'shop.example.com';
const CERTIFICATES = JSON.parse(fs.readFileSync(repoPath('test/fixtures/safeFetch/certificates.json'), 'utf8'));
const ITEMS = [
  {
    slug: 'linen-shirt',
    title: 'Linen shirt',
    price: 49,
    inStock: true,
    photo: 'https://cdn.example.com/linen.jpg',
    tags: ['summer'],
    maker: { name: 'Ann', city: 'Oslo' },
  },
  {
    slug: 'wool-coat',
    title: 'Wool coat',
    price: 180,
    inStock: false,
    photo: 'https://cdn.example.com/coat.jpg',
    tags: ['winter'],
    maker: { name: 'Bo', city: 'Lund' },
  },
  {
    slug: 'canvas-tote',
    title: 'Canvas tote',
    price: 25,
    inStock: true,
    photo: 'https://cdn.example.com/tote.jpg',
    tags: [],
    maker: { name: 'Cy', city: 'Turku' },
  },
];

async function shot(window, name) {
  fs.mkdirSync(flow.SHOTS, { recursive: true });
  const file = path.join(flow.SHOTS, `${name}.png`);
  await window.screenshot({ path: file });
  console.log(`screenshot ${file}`);
}

const read = (project, file) => (fs.existsSync(path.join(project, file)) ? fs.readFileSync(path.join(project, file), 'utf8') : undefined);

async function startApi(state) {
  const server = https.createServer({ cert: CERTIFICATES.leafCertificate, key: CERTIFICATES.leafKey }, (request, response) => {
    const ok = request.headers['authorization'] === `Bearer ${KEY}` && state.up;
    response.writeHead(ok ? 200 : state.up ? 401 : 503, { 'content-type': 'application/json' });
    response.end(JSON.stringify(ok ? { data: { items: ITEMS }, meta: { total: ITEMS.length } } : {}));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return server;
}

async function launch(root, project, port) {
  const bin = path.join(root, 'bin');
  fs.mkdirSync(bin, { recursive: true });
  for (const name of ['claude', 'codex']) {
    fs.writeFileSync(path.join(bin, name), '#!/bin/sh\necho "stand-in 0.0.0"\n');
    fs.chmodSync(path.join(bin, name), 0o755);
  }
  const ca = path.join(root, 'test-ca.pem');
  fs.writeFileSync(ca, CERTIFICATES.testCa);
  const childLookup = path.join(root, 'child-lookup.cjs');
  fs.writeFileSync(
    childLookup,
    `const dns = require('node:dns'); const lookup = dns.lookup;
dns.lookup = function (hostname, options, callback) {
  if (hostname !== ${JSON.stringify(NAME)}) { return lookup.apply(this, arguments); }
  const done = typeof options === 'function' ? options : callback;
  const all = typeof options === 'object' && options !== null && options.all;
  process.nextTick(() => (all ? done(null, [{ address: '127.0.0.1', family: 4 }]) : done(null, '127.0.0.1', 4)));
};
`,
  );
  const environment = {
    ...process.env,
    PATH: `${bin}${path.delimiter}${process.env.PATH ?? ''}`,
    STACKI_FLOW_API_NAME: NAME,
    STACKI_FLOW_API_PORT: String(port),
    STACKI_FLOW_API_CA: CERTIFICATES.testCa,
    // The site's dev server is a child process: it reaches the same server under the same name, trusting the test CA.
    NODE_EXTRA_CA_CERTS: ca,
    STACKI_FLOW_CHILD_OPTIONS: `--require ${childLookup}`,
  };
  delete environment.ELECTRON_RUN_AS_NODE;
  const app = await electron.launch({
    args: [
      '-r',
      repoPath('test/helpers/hiddenFlowPreload.js'),
      '-r',
      repoPath('test/helpers/restFlowNetworkPreload.js'),
      repoPath('dist/electron/main.js'),
      '--use-mock-keychain',
      `--user-data-dir=${path.join(root, 'user-data')}`,
      project,
    ],
    env: environment,
  });
  const window = await app.firstWindow();
  await window.setViewportSize({ width: 1500, height: 900 }).catch(() => undefined);
  await window.emulateMedia({ reducedMotion: 'reduce' });
  await window.locator('button[aria-label^="CMS ("]').waitFor({ timeout: flow.WAIT_MS * 2 });
  return { app, window };
}

async function run() {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-rest-source-flow-')));
  const project = path.join(root, 'site');
  flow.writeFixture(project);
  const state = { up: true };
  const server = await startApi(state);
  const port = server.address().port;
  const { app, window } = await launch(root, project, port);
  try {
    await window.click('button[aria-label^="CMS ("]');
    await window.getByText('Content Collections', { exact: true }).first().click();
    await window.locator('button[title="Add source"]').click();
    await window.getByRole('menuitem', { name: /API \(JSON link\)/ }).waitFor({ timeout: flow.WAIT_MS });
    await shot(window, '1-add-source-menu');
    await window.getByRole('menuitem', { name: /API \(JSON link\)/ }).click();
    // The step: the address, the key in the Authorization header, Get sample.
    await window.locator('.rest-step input[type="url"]').fill(`https://${NAME}:${port}/v1/products`);
    await window.locator('.rest-key .dd-trigger').first().click();
    await window.locator('.dd-option', { hasText: 'Key in the Authorization header' }).first().click();
    await window.locator('.rest-key input[type="password"]').fill(KEY);
    await shot(window, '2-rest-step-address-and-key');
    await window.getByRole('button', { name: 'Get sample' }).click();
    await window.locator('.rest-preview table').waitFor({ timeout: flow.WAIT_MS });
    await shot(window, '3-rest-step-fields');
    // Review: every file as code, the key only masked.
    await window.getByRole('button', { name: 'Review changes' }).click();
    await window.locator('.add-source-file').first().waitFor({ timeout: flow.WAIT_MS });
    assert.equal((await window.content()).includes(KEY), false, 'the review never shows the key');
    assert.equal(read(project, 'src/loaders/rest-json.ts'), undefined, 'nothing is written before Add');
    await shot(window, '4-review-changes');
    await window.locator('.add-source-dialog .modal-footer button.primary').click();
    await window.locator('.add-source-done').waitFor({ timeout: flow.WAIT_MS });
    await shot(window, '5-done');
    assert.match(read(project, '.env') ?? '', new RegExp(`^STACKI_API_PRODUCTS=${KEY}$`, 'm'));
    for (const file of ['src/content.config.ts', 'src/loaders/rest-json.ts', '.stacki/preview/sources/products.json']) {
      assert.equal((read(project, file) ?? '').includes(KEY), false, `${file} never holds the key`);
    }
    await window.getByRole('button', { name: 'Open table' }).click();
    await window.locator('.cms-items-view-toggle, .cms-table-view').first().waitFor({ timeout: flow.WAIT_MS });
    if ((await window.locator('.cms-table-view').count()) === 0) {
      await window.locator('.cms-items-view-toggle [aria-label="Table"]').click();
    }
    await window.locator('.cms-source-refresh').waitFor({ timeout: flow.WAIT_MS });
    await window.locator('.cms-source-refresh').hover();
    await shot(window, '6-table-read-only-refresh');
    assert.equal((await window.content()).includes(KEY), false, 'the table never shows the key');
    // The API goes down: after the 30 s floor, Refresh fails, keeps the rows and turns stale with a toast.
    state.up = false;
    await window.waitForTimeout(31_000);
    await window.locator('.cms-source-refresh').click();
    await window.locator('.cms-source-refresh.is-stale').waitFor({ timeout: flow.WAIT_MS });
    await window.locator('.cms-source-refresh').hover();
    await shot(window, '7-table-stale');
    assert.equal((await window.content()).includes(KEY), false);
    console.log('rest source flow: passed');
  } finally {
    await app.close();
    server.closeAllConnections();
    server.close();
    fs.rmSync(root, { recursive: true, force: true });
  }
}

if (require.main === module) {
  run().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}

module.exports = { run };
