// The real app on a copy of the canvas selection fixture, for test/electron/app/canvasSelection.test.js.
//
// Why the real app: the selection regressions this guards lived between its parts. The frame forgot a click when the app
// republished its text catalog during a save, and text was unpickable only in the markup a real Astro dev server renders
// (the canvas markers leave split text nodes). A hand-written frame page showed neither.
//
// Method: one launch of the built app (Playwright from studio/node_modules, mock keychain, temporary user data, hidden
// window, stand-in claude and codex commands) on a temporary copy of test/fixtures/canvas-selection that borrows Studio's
// Astro. Input is real mouse and keyboard input. What is observed is what a person sees: the outlines and name chips the
// app draws, named by the fixture element each one sits on. Every wait is for a stated condition (waitFor.js).
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { repoPath } = require('./sources.js');
const { pollUntil, waitFor, waitForSteady } = require('./waitFor.js');

const FIXTURE = repoPath('test/fixtures/canvas-selection');
const PAGE = 'src/pages/index.astro';
const WINDOW_PX = { width: 1600, height: 1100 };
// The dev server starts cold and a loaded runner is slow to draw: 600 polls of 50 ms and more per poll.
const START_POLLS_MAX = 1_800;
const SAVE_POLLS_MAX = 600;
// A box the app draws sits on its element within rounding.
const BOX_TOLERANCE_PX = 2;

// Why a missing dependency, or undefined when the suite can run.
function missingRequirement() {
  if (process.platform !== 'darwin') {
    return 'real pointer input in a hidden window runs on macOS only (docs/release-runbook.md)';
  }
  for (const dependency of ['studio/node_modules/playwright', 'studio/node_modules/astro']) {
    if (!fs.existsSync(repoPath(dependency))) {
      return `${dependency} is not installed (npm --prefix studio ci)`;
    }
  }
  return undefined;
}

// Studio's packages, each linked into a real node_modules of the fixture's own, so Vite's caches stay in the temporary copy.
function linkPackages(destination) {
  const source = repoPath('studio/node_modules');
  fs.mkdirSync(destination);
  for (const name of fs.readdirSync(source)) {
    // Dot folders are caches and generated configs, which each project keeps for itself.
    if (!name.startsWith('.') || name === '.bin') {
      fs.symlinkSync(path.join(source, name), path.join(destination, name));
    }
  }
}

function writeProject(root) {
  const project = path.join(root, 'site');
  fs.cpSync(FIXTURE, project, { recursive: true });
  linkPackages(path.join(project, 'node_modules'));
  const bin = path.join(root, 'bin');
  fs.mkdirSync(bin);
  for (const name of ['claude', 'codex']) {
    fs.writeFileSync(path.join(bin, name), '#!/bin/sh\nexit 1\n', { mode: 0o755 });
  }
  return { project, bin };
}

// Runs in the app window: every outline as one line, named by the fixture element it sits on.
function readOutlines(elements) {
  const frame = document.querySelector('.preview-frame-wrap iframe');
  const origin = frame.getBoundingClientRect();
  const scale = origin.width / frame.offsetWidth;
  const near = (left, right) => Math.abs(left - right) <= elements.tolerance;
  const nameOf = (box) => {
    const found = elements.list.find(
      ({ rect }) =>
        near(box.x, origin.x + rect.x * scale) &&
        near(box.y, origin.y + rect.y * scale) &&
        near(box.width, rect.width * scale) &&
        near(box.height, rect.height * scale),
    );
    return found?.name ?? `?${Math.round((box.x - origin.x) / scale)},${Math.round((box.y - origin.y) / scale)}`;
  };
  return Array.from(document.querySelectorAll('.node-outline'), (outline) => {
    const has = (name) => outline.classList.contains(name);
    const type = has('sel') ? 'sel' : 'hover';
    const look = has('text-mark')
      ? 'words'
      : has('tinted')
        ? 'body-hover'
        : has('owner-tag')
          ? 'resting'
          : has('text-owner')
            ? 'field'
            : has('parent')
              ? 'parent'
              : 'plain';
    const owner = has('component') ? 'component' : 'page';
    const chip = outline.querySelector('.node-outline-tag')?.textContent ?? '';
    return `${type} ${nameOf(outline.getBoundingClientRect())} [${chip || '-'}] ${owner} ${look}`;
  }).sort();
}

// Runs in the canvas frame: the fixture's cards and their words, by name. A repeated card is numbered from 1.
function readElements() {
  const named = [];
  const add = (name, element) => {
    const { x, y, width, height } = element.getBoundingClientRect();
    named.push({ name, rect: { x, y, width, height } });
  };
  for (const holder of document.querySelectorAll('.grid > div')) {
    const cards = holder.id === 'others' ? [] : holder.querySelectorAll('.feature, .spill, .overlap, .linked, .composed, .own');
    cards.forEach((card, index) => {
      const name = cards.length > 1 ? `${holder.id}${index + 1}` : holder.id;
      add(name, card);
      for (const part of ['heading', 'text', 'icon']) {
        const element = card.querySelector(`.${part}`);
        if (element) {
          add(`${name}.${part}`, element);
        }
      }
    });
  }
  const others = document.getElementById('others');
  if (others) {
    add('slot', others.querySelector('.slotted'));
    add('slot.heading', others.querySelector('.slotted .heading'));
    add('slot.text', others.querySelector('.slotted .text'));
    add('paragraph', others.querySelector(':scope > p.text'));
  }
  const wrapper = document.querySelector('#nested .wrapper');
  if (wrapper) {
    add('wrapper', wrapper);
  }
  return named;
}

async function openCanvasSelectionApp() {
  assert.equal(missingRequirement(), undefined);
  const { _electron: electron } = require(repoPath('studio/node_modules/playwright'));
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-canvas-selection-')));
  const { project, bin } = writeProject(root);
  const environment = { ...process.env, PATH: `${bin}${path.delimiter}${process.env.PATH}`, ASTRO_TELEMETRY_DISABLED: '1' };
  // Deleted, not emptied: Electron runs as plain Node when the name is set at all.
  delete environment.ELECTRON_RUN_AS_NODE;
  const app = await electron.launch({
    args: [
      '-r',
      repoPath('test/helpers/hiddenFlowPreload.js'),
      repoPath('dist/electron/main.js'),
      '--use-mock-keychain',
      `--user-data-dir=${path.join(root, 'user-data')}`,
      project,
    ],
    env: environment,
  });
  const close = async () => {
    await app.close();
    fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  };
  try {
    const window = await app.firstWindow();
    await app.evaluate(({ BrowserWindow }, size) => BrowserWindow.getAllWindows()[0].setSize(size.width, size.height), WINDOW_PX);
    return { ...(await driver({ app, window, project })), close };
  } catch (error) {
    await close();
    throw error;
  }
}

async function driver({ app, window, project }) {
  const canvas = window.frameLocator('.preview-frame-wrap iframe').first();
  const inFrame = (run, argument) =>
    canvas.locator('body').evaluate((_body, input) => (0, eval)(`(${input.source})`)(input.argument), { source: run.toString(), argument });
  await canvas.locator('#others').waitFor({ timeout: 90_000, state: 'attached' });
  // The frame is loaded again with an ear on what the app tells it, so a save can be waited for by its effect.
  await window.context().addInitScript(() => {
    window.__catalogValues = [];
    window.addEventListener(
      'message',
      (event) => {
        if (event.data?.type === 'avb:text-catalog' && event.data.targets.length > 0) {
          window.__catalogValues = event.data.targets.map((target) => target.value);
        }
      },
      true,
    );
  });
  await inFrame(() => location.reload());
  const catalogValues = () => inFrame(() => window.__catalogValues ?? []).catch(() => []);
  await waitFor({ what: 'the canvas has its text catalog', read: catalogValues, until: (values) => values.length > 5, pollCountMax: START_POLLS_MAX });

  const elements = () => inFrame(readElements);
  const outlines = async () => window.evaluate(readOutlines, { list: await elements(), tolerance: BOX_TOLERANCE_PX });
  // The state once it has stopped changing; `until` narrows which state is waited for.
  const settled = (what, until = () => true) => waitForSteady({ what, read: outlines, until });
  // The state the row expects, held; on time-out the last state seen, for the row to report.
  const reach = async (expected) => {
    const wanted = JSON.stringify([...expected].sort());
    const reached = await pollUntil({ what: 'the expected outlines', read: outlines, until: (state) => JSON.stringify(state) === wanted });
    if (reached.kind !== 'reached') {
      return reached.value;
    }
    return waitForSteady({ what: 'the outlines at rest', read: outlines, until: () => true });
  };

  // A point of a named element, in window coordinates: fractions of its box. A fraction past 1 is below the box.
  const pointAt = async (name, [fractionX, fractionY]) => {
    const named = (await elements()).find((entry) => entry.name === name);
    assert.ok(named, `the fixture has an element named ${name}`);
    const frame = await window.locator('.preview-frame-wrap iframe').first().boundingBox();
    const width = await window
      .locator('.preview-frame-wrap iframe')
      .first()
      .evaluate((element) => element.offsetWidth);
    const scale = frame.width / width;
    const x = frame.x + (named.rect.x + named.rect.width * fractionX) * scale;
    const y = frame.y + (named.rect.y + named.rect.height * fractionY) * scale;
    assert.ok(x > frame.x && x < frame.x + frame.width && y > frame.y && y < frame.y + frame.height, `${name} is in view`);
    return [x, y];
  };
  // Words are pointed at near their start, on their first line; a card at its own padding.
  const DEFAULT_AT = [0.15, 0.5];
  const move = async (name, at = DEFAULT_AT) => {
    const [x, y] = await pointAt(name, at);
    // In a few steps: a pointer that jumps into the canvas frame never leaves the panel it came from.
    await window.mouse.move(x, y, { steps: 6 });
    return [x, y];
  };
  const click = async (name, at) => {
    const [x, y] = await move(name, at);
    await window.mouse.click(x, y);
  };
  const doubleClick = async (name, at) => {
    const [x, y] = await move(name, at);
    await window.mouse.dblclick(x, y);
  };
  // Empty canvas below the grid.
  const clickAway = async () => {
    const frame = await window.locator('.preview-frame-wrap iframe').first().boundingBox();
    await window.mouse.click(frame.x + frame.width - 30, frame.y + frame.height - 30);
  };
  const editingText = () => inFrame(() => document.querySelector('[data-avb-text-editor]')?.textContent.trim() ?? '');
  const source = () => fs.readFileSync(path.join(project, PAGE), 'utf8');
  // A save has landed when the file holds the words and the canvas has been told the words again.
  const saved = async (words) => {
    await waitFor({ what: `the file says "${words}"`, read: source, until: (text) => text.includes(words), pollCountMax: SAVE_POLLS_MAX });
    await waitFor({
      what: `the canvas catalog says "${words}"`,
      read: catalogValues,
      until: (values) => values.some((value) => value.includes(words)),
      pollCountMax: SAVE_POLLS_MAX,
    });
  };
  const reverted = async (words) => {
    await waitFor({ what: `the file no longer says "${words}"`, read: source, until: (text) => !text.includes(words), pollCountMax: SAVE_POLLS_MAX });
    await waitFor({
      what: `the canvas catalog no longer says "${words}"`,
      read: catalogValues,
      until: (values) => values.length > 0 && !values.some((value) => value.includes(words)),
      pollCountMax: SAVE_POLLS_MAX,
    });
  };
  // The menu's own message: a hidden window takes no menu accelerator.
  const menu = (command) => app.evaluate(({ BrowserWindow }, name) => BrowserWindow.getAllWindows()[0].webContents.send(name), `menu:${command}`);
  const treeRow = async (label, index) => {
    await window.locator('.structure-node', { hasText: label }).nth(index).click();
  };
  const appText = () => window.evaluate(() => document.body.innerText);
  const dashes = () => inFrame(() => document.querySelector('[data-avb-text-marks]')?.children.length ?? 0);
  return {
    app,
    window,
    outlines,
    settled,
    reach,
    move,
    click,
    doubleClick,
    clickAway,
    editingText,
    source,
    saved,
    reverted,
    menu,
    treeRow,
    appText,
    dashes,
    type: (words) => window.keyboard.type(words),
  };
}

module.exports = { linkPackages, missingRequirement, openCanvasSelectionApp };
