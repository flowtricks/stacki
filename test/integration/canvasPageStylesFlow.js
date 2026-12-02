// Goal: the component canvas draws a component with every style its page gives it, and runs the component's own
// scripts as its page does. The fixture's Button takes its shape and fill from a source each, all outside the
// component and outside src/styles: a stylesheet only the layout imports (a wavy mask-image data URI), an SVG filter
// and an SVG clipPath the layout's body defines by id, a page-only `<style is:global>` (border-radius), a stylesheet
// the layout's head links from public/ (outline), and a CSS variable a wrapper around the instance sets (the orange
// fill). Its scripts: the component's own `<script>` (marks it, and adds a class on hover), an inline event handler,
// and a layout `<script>` and `<script is:inline>` (each marks the button).
//
// Method: a copy of the Studio fixture's Lumos site in a temporary directory, never the owner's projects; the built
// app (`npm run build:runtime`, `npx vite build`) launched by Playwright with its own user data, a mock keychain and
// hidden windows (test/helpers/hiddenFlowPreload.js), stand-in `claude` and `codex` commands first on PATH. The flow
// reads the Button's computed styles, whether each `url(#id)` it uses resolves, and what each script did, on the page
// and then on the canvas's main frame, and asserts the canvas matches. Screenshots go to the directory given. Outside
// the gate (it starts the dev server): `node test/integration/canvasPageStylesFlow.js <screenshot directory>`;
// STACKI_FIXTURE_MODULES names the fixture's node_modules when this checkout has none (a worktree).
const assert = require('node:assert/strict');
const childProcess = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { repoPath } = require('../helpers/sources.js');
const { waitForSteady } = require('../helpers/waitFor.js');
const { _electron: electron } = require(repoPath('studio/node_modules/playwright'));

const SHOTS = path.resolve(process.argv[2] ?? path.join(os.tmpdir(), 'stacki-canvas-page-styles-shots'));
const SITE = repoPath('studio/test/fixtures/site');
const MODULES = process.env.STACKI_FIXTURE_MODULES ?? path.join(SITE, 'node_modules');
const WAIT_MS = 90_000;

const WAVE_PATH = 'M0,0.12 C0.1,0 0.2,0.24 0.3,0.12 S0.5,0 0.6,0.12 S0.8,0.24 1,0.1 L1,0.88 C0.9,1 0.8,0.76 0.7,0.88 S0.5,1 0.4,0.88 S0.2,0.76 0,0.9 Z';
const MASK_SVG = `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 1 1' preserveAspectRatio='none'><path d='${WAVE_PATH}'/></svg>`;

const LAYOUT_CSS = `.button_wrap {
  mask-image: url("data:image/svg+xml,${encodeURIComponent(MASK_SVG)}");
  mask-size: 100% 100%;
  filter: url(#stacki-wobble);
}
`;

const LAYOUT_DEFINITIONS = `<svg aria-hidden="true" width="0" height="0" style="position: absolute">
      <filter id="stacki-wobble"><feTurbulence baseFrequency="0.02" numOctaves="2" /><feDisplacementMap in="SourceGraphic" scale="6" /></filter>
      <clipPath id="stacki-wave" clipPathUnits="objectBoundingBox"><path d="${WAVE_PATH}" /></clipPath>
    </svg>`;

const LAYOUT_SCRIPTS = `<script>
      document.querySelectorAll(".button_wrap").forEach((button) => button.setAttribute("data-layout-script", "ran"));
    </script>
    <script is:inline>
      document.querySelectorAll(".button_wrap").forEach((button) => button.setAttribute("data-inline-script", "ran"));
    </script>`;

const LAYOUT_STYLE = `<style>
  :global(.button_wrap) {
    clip-path: url(#stacki-wave);
  }
</style>
`;

const BUTTON_SCRIPT = `
<script>
  document.querySelectorAll(".button_wrap").forEach((button) => {
    button.setAttribute("data-component-script", "ran");
    button.addEventListener("mouseenter", () => button.classList.add("is-hovered-js"));
  });
</script>
`;

function replaceOnce(text, find, replacement) {
  assert.ok(text.includes(find), `the fixture holds ${find}`);
  return text.replace(find, replacement);
}

function edit(project, relative, change) {
  const file = path.join(project, relative);
  fs.writeFileSync(file, change(fs.readFileSync(file, 'utf8')));
}

function writeFixture(root) {
  const project = path.join(root, 'site');
  fs.mkdirSync(project, { recursive: true });
  fs.cpSync(path.join(SITE, 'src'), path.join(project, 'src'), { recursive: true });
  fs.cpSync(path.join(SITE, 'public'), path.join(project, 'public'), { recursive: true });
  for (const file of ['package.json', 'astro.config.mjs', 'tsconfig.json']) {
    fs.copyFileSync(path.join(SITE, file), path.join(project, file));
  }
  const cloned = childProcess.spawnSync('cp', ['-c', '-R', MODULES, path.join(project, 'node_modules')], { stdio: 'inherit' });
  assert.equal(cloned.status, 0, 'the fixture packages were cloned');
  fs.writeFileSync(path.join(project, 'src/layouts/shapes.css'), LAYOUT_CSS);
  fs.writeFileSync(path.join(project, 'public/link-shapes.css'), '.button_wrap { outline: 3px dashed rgb(0, 128, 0); outline-offset: 6px; }\n');
  edit(project, 'src/layouts/BaseLayout.astro', (text) => {
    const imported = replaceOnce(text, 'import "@/styles/global.css";', 'import "@/styles/global.css";\nimport "./shapes.css";');
    const linked = replaceOnce(imported, '<slot name="head" />', '<slot name="head" />\n    <link rel="stylesheet" href="/link-shapes.css" />');
    const defined = replaceOnce(linked, '<SkipLink />', `${LAYOUT_DEFINITIONS}\n    <SkipLink />`);
    return replaceOnce(defined, '</body>', `  ${LAYOUT_SCRIPTS}\n  </body>`) + LAYOUT_STYLE;
  });
  edit(project, 'src/components/Button.astro', (text) => {
    const handled = replaceOnce(text, '{...tagAttrs}', '{...tagAttrs}\n      onmouseenter="this.dataset.inlineHandler = \'ran\'"');
    return replaceOnce(handled, '<style is:global>', `${BUTTON_SCRIPT}\n<style is:global>`);
  });
  edit(project, 'src/pages/index.astro', (text) => {
    const imported = replaceOnce(text, '---\n<Layout', 'import Button from "@/components/Button.astro";\n---\n<Layout');
    const placed = replaceOnce(
      imported,
      '</ContentWrapper>',
      '</ContentWrapper>\n    <div class="cta-band" style="--button-background: rgb(255, 120, 0)"><Button>Book a visit</Button></div>',
    );
    return placed + '\n<style is:global>\n  .button_wrap { border-radius: 2.25em 0.25em; }\n</style>\n';
  });
  const bin = path.join(root, 'bin');
  fs.mkdirSync(bin);
  for (const name of ['claude', 'codex']) {
    fs.writeFileSync(path.join(bin, name), '#!/bin/sh\nexit 1\n', { mode: 0o755 });
  }
  return { project, bin };
}

// What the page gives the Button: computed styles, whether each `url(#id)` resolves in its document, what ran.
function probe(frame, selector) {
  return frame
    .locator(selector)
    .first()
    .evaluate((node) => {
      const computed = getComputedStyle(node);
      const resolves = (value) => {
        const id = /url\("?#([^")]+)"?\)/.exec(value)?.[1];
        return id === undefined ? 'none' : String(node.ownerDocument.getElementById(id) !== null);
      };
      return {
        clipPath: computed.clipPath,
        clipPathResolves: resolves(computed.clipPath),
        filter: computed.filter,
        filterResolves: resolves(computed.filter),
        maskImage: computed.maskImage.slice(0, 60),
        borderRadius: computed.borderRadius,
        backgroundColor: computed.backgroundColor,
        outline: `${computed.outlineStyle} ${computed.outlineOffset}`,
        componentScript: node.getAttribute('data-component-script') ?? 'not run',
        layoutScript: node.getAttribute('data-layout-script') ?? 'not run',
        inlineScript: node.getAttribute('data-inline-script') ?? 'not run',
      };
    });
}

async function hovered(frame, selector) {
  const target = frame.locator(selector).first();
  await target.hover({ force: true });
  // Until what the hover did holds still: a handler that never runs leaves it steady at its first reading.
  return waitForSteady({
    what: `what hovering ${selector} did`,
    read: () =>
      target.evaluate((node) => ({
        hoverClass: node.classList.contains('is-hovered-js'),
        inlineHandler: node.getAttribute('data-inline-handler') ?? 'not run',
      })),
    until: () => true,
  });
}

async function menuItem(canvas, window, selector, name) {
  const button = canvas.locator(selector).first();
  const row = window.getByRole('menuitem', { name });
  for (let attempt = 0; attempt < 5; attempt++) {
    await button.click({ force: true });
    await button.click({ button: 'right', force: true });
    if (
      await row.waitFor({ timeout: 3_000 }).then(
        () => true,
        () => false,
      )
    ) {
      await row.click();
      return;
    }
    await window.keyboard.press('Escape');
  }
  throw new Error(`The instance's menu never offered ${name}`);
}

function electronEnvironment(bin) {
  const environment = { ...process.env, PATH: `${bin}${path.delimiter}${process.env.PATH ?? ''}` };
  delete environment.ELECTRON_RUN_AS_NODE;
  return environment;
}

(async () => {
  fs.mkdirSync(SHOTS, { recursive: true });
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-canvas-page-styles-')));
  const { project, bin } = writeFixture(root);
  const app = await electron.launch({
    args: [
      '-r',
      repoPath('test/helpers/hiddenFlowPreload.js'),
      repoPath('dist/electron/main.js'),
      '--use-mock-keychain',
      `--user-data-dir=${path.join(root, 'user-data')}`,
      project,
    ],
    env: electronEnvironment(bin),
  });
  const shot = async (name) => {
    const png = await app.evaluate(async ({ BrowserWindow }) => {
      const windows = BrowserWindow.getAllWindows();
      const target = windows.find((candidate) => /index\.html/.test(candidate.webContents.getURL())) ?? windows[0];
      return target === undefined ? '' : (await target.capturePage()).toPNG().toString('base64');
    });
    const file = path.join(SHOTS, name);
    fs.writeFileSync(file, Buffer.from(png, 'base64'));
    console.log(`shot ${file}`);
  };
  try {
    const window = await app.firstWindow();
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setSize(1600, 1000));
    const canvas = window.frameLocator('.preview-frame-wrap iframe').first();
    const onPageSelector = '.cta-band .button_wrap';
    await canvas.locator(onPageSelector).waitFor({ timeout: WAIT_MS });
    await canvas.locator(onPageSelector).scrollIntoViewIfNeeded();
    // The page's scripts have run and its stylesheets applied once the reading holds still.
    const pageStyles = await waitForSteady({
      what: 'the page’s Button',
      read: () => probe(canvas, onPageSelector),
      until: (styles) => styles.componentScript === 'ran',
    });
    await shot('1-page.png');
    const page = { ...pageStyles, ...(await hovered(canvas, onPageSelector)) };

    await menuItem(canvas, window, onPageSelector, 'Open in canvas');
    const onCanvasSelector = 'stacki-frame[data-frame="variant=main"] .button_wrap';
    await canvas.locator(`html[data-stacki-ready] ${onCanvasSelector}`).waitFor({ timeout: WAIT_MS });
    const canvasStyles = await waitForSteady({
      what: 'the canvas’s Button',
      read: () => probe(canvas, onCanvasSelector),
      until: (styles) => styles.componentScript === 'ran',
    });
    await shot('2-canvas.png');
    const onCanvas = { ...canvasStyles, ...(await hovered(canvas, onCanvasSelector)) };
    console.log(JSON.stringify({ page, canvas: onCanvas }, undefined, 2));
    // An inline script is deliberately not run on the canvas (docs/component-canvas-context.md): it may be a tag
    // manager or an analytics snippet, and nothing tells it apart from one that styles.
    assert.equal(onCanvas.inlineScript, 'not run', 'the layout’s inline script is not run on the canvas');
    assert.deepEqual({ ...onCanvas, inlineScript: page.inlineScript }, page, 'the canvas draws and runs the Button as its page does');
    console.log('canvas matches the page');
  } finally {
    await app.close().catch(() => undefined);
    fs.rmSync(root, { recursive: true, force: true });
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
