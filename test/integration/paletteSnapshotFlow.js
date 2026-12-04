// Goal: see the insert palette's component cards draw in the real app, and keep screenshots for a person. Every
// project component with a file gets a picture (once every tile timed out: Chromium gives a cross-origin frame
// outside the viewport no animation frames, and the producing frames were parked off screen). A card draws what
// inserting the component writes when .stacki/components.json has a recipe for it (its props and nested children);
// without one, the component's own prop defaults; a required prop that neither gives is filled with sample data.
// "Try with sample data" on a card that still has nothing either draws it or says why in a toast.
//
// Method: a copy of the Studio fixture's Lumos site (its installed packages cloned beside it, copy-on-write on
// macOS) with a few components and recipes written for the checks, never the owner's projects. The built app
// (`npm run build:electron`, `npx vite build`) is launched by Playwright with its own user data directory, a mock
// keychain and hidden windows (test/helpers/hiddenFlowPreload.js), opened on the fixture, and driven with real keys
// and clicks; each card's picture is read from the srcdoc its tile shows. Outside the gate (it starts the dev
// server): `node test/integration/paletteSnapshotFlow.js <screenshot directory>`.
const assert = require('node:assert/strict');
const childProcess = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { repoPath } = require('../helpers/sources.js');
// Playwright is Studio's dev dependency (its browser tests); Desktop reuses it here rather than adding its own copy.
const { _electron: electron } = require(repoPath('studio/node_modules/playwright'));

const SHOTS = path.resolve(process.argv[2] ?? path.join(os.tmpdir(), 'stacki-palette-snapshot-shots'));
const SITE = repoPath('studio/test/fixtures/site');
const WAIT_MS = 90_000;
// Polls of one second while the tiles render, three at a time: two minutes covers the fixture's forty cards.
const POLLS_MAX = 120;

function writeFixture(project) {
  fs.mkdirSync(project, { recursive: true });
  fs.cpSync(path.join(SITE, 'src'), path.join(project, 'src'), { recursive: true });
  fs.cpSync(path.join(SITE, 'public'), path.join(project, 'public'), { recursive: true });
  for (const file of ['package.json', 'astro.config.mjs', 'tsconfig.json']) {
    fs.copyFileSync(path.join(SITE, file), path.join(project, file));
  }
  const cloned = childProcess.spawnSync('cp', ['-c', '-R', path.join(SITE, 'node_modules'), path.join(project, 'node_modules')], { stdio: 'inherit' });
  assert.equal(cloned.status, 0, 'the fixture packages were cloned');
  const write = (file, text) => {
    fs.mkdirSync(path.dirname(path.join(project, file)), { recursive: true });
    fs.writeFileSync(path.join(project, file), text);
  };
  // Its own defaults, and no recipe: the card shows them.
  write(
    'src/components/Badge.astro',
    '---\ninterface Props {\n  variant?: "main" | "quiet";\n  text?: string;\n}\nconst { variant = "main", text = "Default badge" } = Astro.props;\n---\n<span class:list={["badge", `is-${variant}`]}>{text}</span>\n<style is:global>\n  .badge { display: inline-block; padding: 0.25rem 0.5rem; background: #ddd; }\n</style>\n',
  );
  // A required prop with no default and no recipe: the card fills it with sample data.
  write(
    'src/components/Needs.astro',
    '---\ninterface Props {\n  title: string;\n  published: Date;\n}\nconst { title, published } = Astro.props;\n---\n<p class="needs">{title} ({published.getUTCFullYear()})</p>\n',
  );
  // Recipes: the card draws what an insert writes, nested children included.
  write(
    '.stacki/components.json',
    `${JSON.stringify(
      {
        version: 1,
        components: {
          'src/components/Button.astro': { text: 'Recipe button' },
          'src/components/wrapper/ButtonWrapper.astro': {
            children: [
              { component: 'src/components/Button.astro' },
              { component: 'src/components/Button.astro', props: { emphasis: 'secondary' }, text: 'Second from recipe' },
            ],
          },
        },
      },
      undefined,
      2,
    )}\n`,
  );
}

// Deleted, not emptied: Electron runs as plain Node when the name is set at all.
function electronEnvironment() {
  const environment = { ...process.env };
  delete environment.ELECTRON_RUN_AS_NODE;
  return environment;
}

/** Each card: its label, and what its tile shows (the picture's markup, the reason it has none, or still waiting). */
function readCards(window) {
  return window.evaluate(() =>
    [...document.querySelectorAll('.insert-results .insert-card')].map((card) => {
      const frame = card.querySelector('.insert-snapshot-frame');
      const note = card.querySelector('.insert-surface-note');
      return {
        label: card.querySelector('.insert-item-label')?.textContent ?? '',
        picture: frame === null ? undefined : (frame.getAttribute('srcdoc') ?? ''),
        reason: note === null ? undefined : (card.querySelector('.info-hint-text')?.textContent ?? ''),
      };
    }),
  );
}

(async () => {
  fs.mkdirSync(SHOTS, { recursive: true });
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-palette-snapshots-')));
  const project = path.join(root, 'site');
  writeFixture(project);
  const app = await electron.launch({
    // A mock keychain (never the person's login keychain) and hidden windows; HOME is left as it is.
    args: [
      '-r',
      repoPath('test/helpers/hiddenFlowPreload.js'),
      repoPath('dist/electron/main.js'),
      '--use-mock-keychain',
      `--user-data-dir=${path.join(root, 'user-data')}`,
      project,
    ],
    env: electronEnvironment(),
  });
  // Captured by main (capturePage), which never waits on the page: a window behind others still answers.
  const shot = async (name) => {
    const png = await app.evaluate(async ({ BrowserWindow }) => {
      const target = BrowserWindow.getAllWindows().find((candidate) => candidate.isVisible()) ?? BrowserWindow.getAllWindows()[0];
      return target === undefined ? '' : (await target.capturePage()).toPNG().toString('base64');
    });
    fs.writeFileSync(path.join(SHOTS, name), Buffer.from(png, 'base64'));
    console.log(`shot ${path.join(SHOTS, name)}`);
  };
  const results = {};
  try {
    const window = await app.firstWindow();
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setSize(1600, 1000));
    await window.frameLocator('.preview-frame-wrap iframe').first().locator('body').waitFor({ timeout: WAIT_MS });
    await window.keyboard.press('Meta+k');
    await window.locator('.insert-palette').waitFor({ timeout: WAIT_MS });
    await window
      .locator('.insert-palette [role="tab"]', { hasText: /^Components$/ })
      .first()
      .click();
    let cards = [];
    for (let poll = 0; poll < POLLS_MAX; poll++) {
      cards = await readCards(window);
      if (cards.length > 0 && cards.every((card) => card.picture !== undefined || card.reason !== undefined)) {
        break;
      }
      await new Promise((resolve) => setTimeout(resolve, 1000));
    }
    const pictured = cards.filter((card) => card.picture !== undefined);
    results.cards = cards.length;
    results.pictured = pictured.length;
    results.unavailable = cards.filter((card) => card.reason !== undefined).map((card) => `${card.label}: ${card.reason}`);
    await shot('01-components.png');
    // The stage of a card's picture: the component's markup, without the styles the picture carries.
    const picture = (label) => {
      const markup = cards.find((card) => card.label === label)?.picture ?? '';
      const stage = markup.indexOf('<div id="avb-stage"');
      return stage < 0 ? markup.slice(0, 200) : markup.slice(stage);
    };
    // A recipe is what the card draws: its text, and its nested children with their own props.
    assert.match(picture('Button'), /Recipe button/, 'the Button card draws its recipe');
    assert.match(picture('ButtonWrapper'), /Recipe button/, "the wrapper's nested Button keeps its own recipe");
    assert.match(picture('ButtonWrapper'), /Second from recipe/, 'the nested child the recipe names');
    assert.match(picture('ButtonWrapper'), /button_wrap secondary/, "the nested child's recipe props");
    // No recipe: the component's own defaults.
    assert.match(picture('Badge'), /class="badge is-main"/, 'the default variant');
    assert.match(picture('Badge'), /Default badge/, 'the default text');
    // A required prop nothing gives: sample data, drawn without a click (a sample date is a real Date).
    assert.match(picture('Needs'), /<p class="needs"[^>]*>Needs \(2025\)<\/p>/, 'required props are filled with sample data');
    assert.match(picture('Needs'), /data-label="defaults"/, 'drawn by the first attempt: its own defaults with sample data where required');
    assert.ok(pictured.length >= cards.length - 5, `nearly every card has a picture: ${JSON.stringify(results.unavailable)}`);

    await window.locator('.insert-search-row input').fill('button');
    await window.locator('.insert-results .insert-card .insert-snapshot-frame').nth(1).waitFor({ timeout: WAIT_MS });
    await new Promise((resolve) => setTimeout(resolve, 1500));
    await shot('02-search-button.png');

    // Try with sample data on a card that still has nothing: it draws, or a toast says why.
    await window.locator('.insert-search-row input').fill('');
    const retry = window.locator('.insert-surface-retry').first();
    if ((await retry.count()) > 0) {
      const toastsBefore = await window.locator('.toast-slot').count();
      await retry.click();
      for (let poll = 0; poll < 30; poll++) {
        const toasts = await window.locator('.toast-slot').count();
        const notes = await window.locator('.insert-surface-retry').count();
        if (toasts > toastsBefore || notes < results.unavailable.length) {
          break;
        }
        await new Promise((resolve) => setTimeout(resolve, 1000));
      }
      results.retryToast = await window
        .locator('.toast-slot')
        .last()
        .innerText()
        .catch(() => '');
      assert.ok(
        results.retryToast.length > 0 || (await window.locator('.insert-surface-retry').count()) < results.unavailable.length,
        'the retry did something',
      );
      await shot('03-retry.png');
    }
    console.log(JSON.stringify(results, undefined, 2));
  } finally {
    await app.close().catch(() => undefined);
    fs.rmSync(root, { recursive: true, force: true });
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
