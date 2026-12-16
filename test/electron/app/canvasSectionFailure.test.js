// Goal: one section that fails to render no longer locks the whole canvas (the report: "one section that fails to
// render locks the whole canvas"). On a page whose middle component throws as it renders, the canvas shows the page:
// the sections around it render, can be selected from the canvas and from the Navigator, and their text can be edited
// and saved (the page's own heading beside them); the broken section is a placeholder that names the component, the error and the file, sits where the
// component would and selects as the component; the app says so in a toast whose "Open file" opens the broken file;
// and fixing the file replaces the placeholder with the section and takes the toast down.
//   node test/electron/app/canvasSectionFailure.test.js
// Method: the real built app on a real Astro dev server (Playwright from studio/node_modules, mock keychain, temporary
// user data, hidden window), on a project generated into a temporary folder (never the owner's) that borrows Studio's
// Astro (canvasSelectionApp.js linkPackages). Input is real mouse and keyboard input. Every wait is for a stated
// condition (waitFor.js), never a fixed pause. A screenshot of the window with the placeholder selected is written to
// node_modules/.stacki-test/canvas-section-failure/ and the temporary project is removed at the end.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { repoPath } = require('../../helpers/sources.js');
const { waitFor } = require('../../helpers/waitFor.js');
const { linkPackages, missingRequirement } = require('../../helpers/canvasSelectionApp.js');

const WINDOW_PX = { width: 1500, height: 1000 };
// The dev server starts cold; a loaded machine is slow to draw: polls of 50 ms and more each.
const START_POLLS_MAX = 1_800;
const STEP_POLLS_MAX = 600;
const SHOTS = repoPath('node_modules/.stacki-test/canvas-section-failure');

const BROKEN = '---\nconst data = undefined;\nconst first = data.items[0];\n---\n<section class="broken"><h2>{first}</h2></section>\n';
const FIXED = '---\nconst first = "Mended";\n---\n<section class="broken"><h2 class="broken-title">{first}</h2></section>\n';
const FILES = {
  'package.json': '{ "name": "section-failure-fixture", "private": true, "type": "module", "dependencies": { "astro": "*" } }\n',
  'astro.config.mjs': "import { defineConfig } from 'astro/config';\n\nexport default defineConfig({});\n",
  'src/components/Hero.astro':
    '<section class="hero" style="padding:32px;background:#eef3ff"><h1 class="hero-title">Welcome</h1><p class="hero-text">Every other section still works.</p></section>\n',
  'src/components/Broken.astro': BROKEN,
  'src/components/Footer.astro': '<footer class="footer" style="padding:32px;background:#f3f3f3"><p class="footer-text">Footer words</p></footer>\n',
  'src/pages/index.astro':
    "---\nimport Hero from '../components/Hero.astro';\nimport Broken from '../components/Broken.astro';\nimport Footer from '../components/Footer.astro';\n---\n" +
    '<html><body style="margin:0;font-family:sans-serif">\n<h1 class="page-title">Page heading</h1>\n<Hero />\n<Broken />\n<Footer />\n</body></html>\n',
};

function writeProject(root) {
  const project = path.join(root, 'site');
  for (const [name, text] of Object.entries(FILES)) {
    fs.mkdirSync(path.dirname(path.join(project, name)), { recursive: true });
    fs.writeFileSync(path.join(project, name), text);
  }
  linkPackages(path.join(project, 'node_modules'));
  const bin = path.join(root, 'bin');
  fs.mkdirSync(bin);
  for (const name of ['claude', 'codex']) {
    fs.writeFileSync(path.join(bin, name), '#!/bin/sh\nexit 1\n', { mode: 0o755 });
  }
  return { project, bin };
}

const missing = missingRequirement();

test('one section that fails to render leaves the rest of the canvas editable', { skip: missing ?? false, timeout: 240_000 }, async (context) => {
  const { _electron: electron } = require(repoPath('studio/node_modules/playwright'));
  // The native real path, as Desktop opens a project: Windows' short temp name would give Astro page ids Vite never matches.
  const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-section-failure-')));
  const { project, bin } = writeProject(root);
  const environment = { ...process.env, PATH: `${bin}${path.delimiter}${process.env.PATH}`, ASTRO_TELEMETRY_DISABLED: '1' };
  delete environment.ELECTRON_RUN_AS_NODE; // Electron runs as plain Node when the name is set at all.
  const app = await electron.launch({
    args: [
      '-r',
      repoPath('test/helpers/hiddenFlowPreload.js'),
      repoPath('dist/electron/main.js'),
      '--use-mock-keychain',
      '--lang=en-US',
      `--user-data-dir=${path.join(root, 'user-data')}`,
      project,
    ],
    env: environment,
  });
  context.after(async () => {
    await app.close();
    fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  });
  const window = await app.firstWindow();
  await app.evaluate(({ BrowserWindow }, size) => BrowserWindow.getAllWindows()[0].setSize(size.width, size.height), WINDOW_PX);
  const frameLocator = window.frameLocator('.preview-frame-wrap iframe').first();
  const brokenFile = path.join(project, 'src/components/Broken.astro');
  const pageFile = path.join(project, 'src/pages/index.astro');
  const appText = () => window.evaluate(() => document.body.innerText);
  const inFrame = (run) => frameLocator.locator('body').evaluate((_body, source) => (0, eval)(`(${source})`)(), run.toString());

  // The page renders: the sections around the broken one, and a placeholder in its place.
  await frameLocator.locator('stacki-render-failure').waitFor({ timeout: 120_000, state: 'attached' });
  const placeholder = await inFrame(() => {
    const element = document.querySelector('stacki-render-failure');
    const previous = element.previousElementSibling;
    const next = element.nextElementSibling;
    return {
      name: element.getAttribute('data-avb-failed-name'),
      file: element.getAttribute('data-avb-failed-file'),
      message: element.getAttribute('data-avb-failed-message'),
      text: element.innerText,
      between: [previous?.className, next?.className],
      height: element.getBoundingClientRect().height,
      sections: document.querySelectorAll('.hero-title, .footer-text').length,
    };
  });
  assert.equal(placeholder.name, 'Broken');
  assert.equal(placeholder.file, 'src/components/Broken.astro');
  assert.match(placeholder.message, /reading 'items'/);
  assert.match(placeholder.text, /Broken[\s\S]*reading 'items'[\s\S]*src\/components\/Broken\.astro/);
  assert.deepEqual(placeholder.between, ['hero', 'footer'], 'the placeholder stands where the component would');
  assert.ok(placeholder.height > 40, 'the placeholder is visible');
  assert.equal(placeholder.sections, 2, 'the sections around it rendered');

  // The app says so, in words, with a way to open the file.
  await waitFor({
    what: 'the toast says Broken could not render',
    read: appText,
    until: (text) => /Broken couldn’t render/.test(text),
    pollCountMax: STEP_POLLS_MAX,
  });

  // A healthy section selects from the canvas.
  const frameBox = async () => window.locator('.preview-frame-wrap iframe').first().boundingBox();
  const frameScale = async () => {
    const box = await frameBox();
    const width = await window
      .locator('.preview-frame-wrap iframe')
      .first()
      .evaluate((element) => element.offsetWidth);
    return { box, scale: box.width / width };
  };
  const pointOf = async (selector, fractionX = 0.1) => {
    const rect = await frameLocator
      .locator(selector)
      .first()
      .evaluate((element) => {
        const { x, y, width, height } = element.getBoundingClientRect();
        return { x, y, width, height };
      });
    const { box, scale } = await frameScale();
    return [box.x + (rect.x + rect.width * fractionX) * scale, box.y + (rect.y + rect.height / 2) * scale];
  };
  const selectedOutlines = () => window.evaluate(() => document.querySelectorAll('.node-outline.sel').length);
  const clickAt = async (selector, fractionX) => {
    const [x, y] = await pointOf(selector, fractionX);
    await window.mouse.move(x, y, { steps: 6 });
    await window.mouse.click(x, y);
  };
  await clickAt('.hero');
  await waitFor({ what: 'the Hero section is selected on the canvas', read: selectedOutlines, until: (count) => count > 0, pollCountMax: STEP_POLLS_MAX });

  // The Navigator lists the page, the broken section with the rest, and selects from there too.
  const rows = () => window.evaluate(() => Array.from(document.querySelectorAll('.structure-node'), (row) => row.innerText.trim()).join('|'));
  await waitFor({
    what: 'the Navigator lists Hero, Broken and Footer',
    read: rows,
    until: (text) => /Hero/.test(text) && /Broken/.test(text) && /Footer/.test(text),
    pollCountMax: STEP_POLLS_MAX,
  });
  await window.locator('.structure-node', { hasText: 'Footer' }).first().click();
  await waitFor({ what: 'the Footer row selects', read: selectedOutlines, until: (count) => count > 0, pollCountMax: STEP_POLLS_MAX });

  // Text in a healthy section edits and saves.
  await clickAt('.page-title');
  const [titleX, titleY] = await pointOf('.page-title', 0.05);
  await window.mouse.dblclick(titleX, titleY);
  await waitFor({
    what: 'the heading opens for typing',
    read: () => inFrame(() => document.querySelector('[data-avb-text-editor]')?.textContent.trim() ?? ''),
    until: (text) => text.length > 0,
    pollCountMax: STEP_POLLS_MAX,
  });
  await window.keyboard.type('Hi ');
  await clickAt('.footer-text');
  await waitFor({
    what: 'the typed words are saved',
    read: () => fs.readFileSync(pageFile, 'utf8'),
    until: (text) => text.includes('Hi '),
    pollCountMax: STEP_POLLS_MAX,
  });

  // The placeholder selects as the component.
  await clickAt('stacki-render-failure', 0.5);
  await waitFor({
    what: 'the placeholder is selected as the Broken instance',
    read: () => window.evaluate(() => Array.from(document.querySelectorAll('.node-outline.sel'), (outline) => outline.innerText).join('|')),
    until: (chips) => /Broken/.test(chips),
    pollCountMax: STEP_POLLS_MAX,
  });
  fs.mkdirSync(SHOTS, { recursive: true });
  await window.screenshot({ path: path.join(SHOTS, 'placeholder-selected.png') });

  // "Open file" opens the broken component's file.
  await window.getByRole('button', { name: 'Open file' }).first().click();
  await waitFor({
    what: 'the code window shows Broken.astro',
    read: appText,
    until: (text) => text.includes('src/components/Broken.astro') && text.includes('data.items'),
    pollCountMax: STEP_POLLS_MAX,
  });
  await window.screenshot({ path: path.join(SHOTS, 'file-opened.png') });

  // Fixing the file brings the section back and takes the notice down.
  fs.writeFileSync(brokenFile, FIXED);
  await frameLocator.locator('.broken-title').waitFor({ timeout: 60_000, state: 'attached' });
  assert.equal(await inFrame(() => document.querySelectorAll('stacki-render-failure').length), 0);
  await waitFor({ what: 'the toast goes away', read: appText, until: (text) => !/Broken couldn’t render/.test(text), pollCountMax: STEP_POLLS_MAX });
});
