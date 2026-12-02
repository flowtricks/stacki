// Goal: see the CMS table work like Airtable in the real app, end to end, and keep screenshots for a person: cells
// edit where they are (text, numbers, switches, long text in a box over the cell with no backdrop, dates, pictures and
// rich text in panels anchored to the cell), the keyboard moves, edits, clears and undoes; the view bar hides, moves,
// pins, sorts, filters and groups fields and sets the row height; a field's header drags to move its column; saved
// views are written to `.stacki/cms-views.json`, survive a relaunch, and degrade when they name a field that is gone;
// a 5,000-row collection opens, sorts and scrolls within a budget; and the table fits a phone's width.
//
// Method: a generated fixture project in a temporary directory (the studio fixture site, its installed packages cloned
// beside it copy-on-write), never the owner's projects. The built app (`npm run build:runtime`, `npx vite build`) is
// launched by Playwright's Electron driver with a mock keychain, its own user data directory, a hidden window and
// stand-in `claude` and `codex` commands first on PATH, and driven with real clicks, drags and keys. Files are read
// from disk to check what was written. Outside the gate (it starts the dev server):
// `node test/integration/cmsTableFlow.js <screenshot directory>`.
const assert = require('node:assert/strict');
const childProcess = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { repoPath } = require('../helpers/sources.js');
const { waitFor } = require('../helpers/waitFor.js');
// Playwright is Studio's dev dependency (its browser tests); Desktop reuses it here rather than adding its own copy.
const { _electron: electron } = require(repoPath('studio/node_modules/playwright'));

const SHOTS = path.resolve(process.argv[2] ?? path.join(os.tmpdir(), 'stacki-cms-table-shots'));
const SITE = repoPath('studio/test/fixtures/site');
// The fixture site's packages: this checkout's, or another checkout's named in STACKI_FIXTURE_MODULES (read only).
const MODULES = process.env['STACKI_FIXTURE_MODULES'] ?? path.join(SITE, 'node_modules');
const WAIT_MS = 30_000;
const BIG_ROWS = 5_000;
// The 5,000-row budgets: opening the table, and re-sorting it from the header menu.
const OPEN_BUDGET_MS = 3_000;
const SORT_BUDGET_MS = 1_000;
const MOD = process.platform === 'darwin' ? 'Meta' : 'Control';

const PRODUCTS = [
  {
    title: 'Linen shirt',
    price: 49,
    live: true,
    released: '2026-03-01',
    colour: '#1e90ff',
    photo: '/favicon.svg',
    tags: ['summer', 'cotton'],
    slug: 'linen-shirt',
    link: 'https://example.com/linen',
    body: '<p>Soft <strong>linen</strong> for warm days.</p>',
  },
  {
    title: 'Wool coat',
    price: 180,
    live: false,
    released: '2025-10-15',
    colour: '#333333',
    photo: '',
    tags: ['winter'],
    slug: 'wool-coat',
    link: 'https://example.com/coat',
    body: '<p>Warm.</p>',
  },
  {
    title: 'Canvas tote',
    price: 25,
    live: true,
    released: '2026-01-20',
    colour: '#c0a060',
    photo: '',
    tags: [],
    slug: 'canvas-tote',
    link: '',
    body: '<p>Carries everything.</p>',
  },
];
const FAQS = [
  { question: 'How long does shipping take?', answer: 'Most orders arrive in three to five days. '.repeat(6).trim() },
  { question: 'Can I return an item?', answer: 'Yes, within thirty days.' },
  { question: 'Do you ship abroad?', answer: 'To most countries.' },
];

function writeFixture(project) {
  fs.mkdirSync(project, { recursive: true });
  fs.cpSync(path.join(SITE, 'src'), path.join(project, 'src'), { recursive: true });
  fs.cpSync(path.join(SITE, 'public'), path.join(project, 'public'), { recursive: true });
  for (const file of ['package.json', 'astro.config.mjs', 'tsconfig.json']) {
    fs.copyFileSync(path.join(SITE, file), path.join(project, file));
  }
  const cloned = childProcess.spawnSync('cp', ['-c', '-R', MODULES, path.join(project, 'node_modules')], { stdio: 'inherit' });
  assert.equal(cloned.status, 0, 'the fixture packages were cloned');
  const write = (file, value) => fs.writeFileSync(path.join(project, file), `${JSON.stringify(value, undefined, 2)}\n`);
  write('src/data/products.json', PRODUCTS);
  write('src/data/faqs.json', FAQS);
  const kinds = ['Guide', 'News', 'Story', 'Update'];
  write(
    'src/data/big.json',
    Array.from({ length: BIG_ROWS }, (_, index) => ({
      name: `Row ${index + 1}`,
      score: (index * 7919) % 1000,
      kind: kinds[index % kinds.length],
      done: index % 3 === 0,
    })),
  );
}

// Stand-ins for the agent commands the app looks for, first on PATH, so a run never starts a real one.
function standInCommands(root) {
  const bin = path.join(root, 'bin');
  fs.mkdirSync(bin, { recursive: true });
  for (const name of ['claude', 'codex']) {
    fs.writeFileSync(path.join(bin, name), '#!/bin/sh\necho "stand-in 0.0.0"\n');
    fs.chmodSync(path.join(bin, name), 0o755);
  }
  return bin;
}

// Deleted, not emptied: Electron runs as plain Node when the name is set at all.
function electronEnvironment(bin) {
  const environment = { ...process.env, PATH: `${bin}${path.delimiter}${process.env.PATH ?? ''}` };
  delete environment.ELECTRON_RUN_AS_NODE;
  return environment;
}

async function launch(root, project) {
  const app = await electron.launch({
    args: [
      '-r',
      repoPath('test/helpers/hiddenFlowPreload.js'),
      repoPath('dist/electron/main.js'),
      '--use-mock-keychain',
      `--user-data-dir=${path.join(root, 'user-data')}`,
      project,
    ],
    env: electronEnvironment(standInCommands(root)),
  });
  const window = await app.firstWindow();
  await window.setViewportSize({ width: 1500, height: 900 }).catch(() => undefined);
  // Panels open without their motion, so a measured box is where the panel rests (the table respects this setting).
  await window.emulateMedia({ reducedMotion: 'reduce' });
  await window.locator('button[aria-label^="CMS ("]').waitFor({ timeout: WAIT_MS * 2 });
  return { app, window };
}

module.exports = { PRODUCTS, FAQS, BIG_ROWS, OPEN_BUDGET_MS, SORT_BUDGET_MS, MOD, SHOTS, WAIT_MS, writeFixture, launch, waitFor };

if (require.main === module) {
  require('./cmsTableSteps.js')
    .run()
    .catch((error) => {
      console.error(error);
      process.exitCode = 1;
    });
}
