// Goal: in the real desktop app, an "Other files" row of the Frontmatter panel (`{ getServices }  @/utils/…ts`)
// opens its module in the Files editor on the imported declaration: the declaration's lines, its doc comment
// included, are scrolled into the middle of the view (a long one to the top of it) and carry a background band that
// fades out on its own; a module that only re-exports the name opens at the top with no band; asking again for the
// file already open reveals again.
//
// Method: the soak harness (test/helpers/e2e/soakLaunch.js) starts the real desktop app, hidden, on a copy of the
// Lumos fixture site (never a person's project), with an isolated user-data directory and the mock keychain. The
// scenario writes three modules into the copy (a short documented function deep in a file, a long function, a barrel)
// and imports them on the home page, selects the Frontmatter row in the navigator and presses each Other files row
// with real input events. It reads the band's lines and the scroll position from the page and screenshots the
// editor while the band shows and after it has faded. The suite skips (and says why) where the fixture's Astro
// install or the built main process is missing. Run it by hand with `node test/renderer/frontmatter/importRevealSoak.test.js`.

const fs = require('node:fs');
const path = require('node:path');

const WAIT_MS_MAX = 30000;
const POLL_MS = 100;

const filler = (prefix, count) =>
  Array.from({ length: count }, (_, index) => `export function ${prefix}${index}(value: number): number {\n  return value + ${index};\n}\n`).join('\n');

const SHORT_MODULE = `${filler('early', 20)}
/**
 * Every service the site offers, sorted by title.
 * Read once per build.
 */
export async function getServices(): Promise<string[]> {
  const all = ['Design', 'Build', 'Launch'];
  return all.sort();
}

${filler('late', 20)}`;

const LONG_MODULE = `${filler('before', 12)}
// The whole catalog, grouped.
export function buildCatalog(): Record<string, number> {
${Array.from({ length: 40 }, (_, index) => `  const entry${index} = ${index};`).join('\n')}
  return { first: entry0, last: entry39 };
}

${filler('after', 12)}`;

const BARREL_MODULE = `${filler('barrel', 10)}
export { remoteThing } from './revealShort';
`;

const IMPORTS = [
  'import { getServices } from "@/utils/revealShort.ts";',
  'import { buildCatalog } from "@/utils/revealLong.ts";',
  'import { remoteThing } from "@/utils/revealBarrel.ts";',
].join('\n');

// --- Node side: start the app and read its verdict -----------------------------------------

async function orchestrate() {
  const { runSoak, soakUnavailableReason } = require('../../helpers/e2e/soakLaunch.js');
  const unavailable = soakUnavailableReason();
  if (unavailable !== undefined) {
    console.log(`# skip importRevealSoak: ${unavailable}`);
    return;
  }
  const { repoPath } = require('../../helpers/sources.js');
  const outDirectory = process.env.STACKI_SCREENSHOT_DIR ?? repoPath('node_modules/.stacki-test/import-reveal');
  fs.mkdirSync(outDirectory, { recursive: true });
  const { code } = await runSoak({ scenarioModule: __filename, options: { outDirectory }, keepDirectory: false });
  const reportFile = path.join(outDirectory, 'report.json');
  if (code !== 0 || !fs.existsSync(reportFile)) {
    console.error(`not ok - the run did not finish (exit ${code})`);
    process.exitCode = 1;
    return;
  }
  const report = JSON.parse(fs.readFileSync(reportFile, 'utf8'));
  for (const note of report.notes) {
    console.log(`# ${note}`);
  }
  for (const failure of report.failures) {
    console.error(`not ok - ${failure}`);
    process.exitCode = 1;
  }
  if (process.exitCode !== 1) {
    console.log(`ok - ${report.checked} checks: an import row opens its module on the declaration`);
  }
}

// --- Electron side: act, and check ------------------------------------------------------------

async function runInElectron({ window, project, options }) {
  const { createDriver } = require('../../helpers/e2e/soakDriver.js');
  const { pollUntil, waitForSteady } = require('../../helpers/waitFor.js');
  const { installRecorder } = require('../../helpers/e2e/panelRecorder.js');
  const driver = createDriver(window, project);
  const report = { checked: 0, failures: [], notes: [] };
  const check = (what, condition, detail) => {
    report.checked += 1;
    if (!condition) {
      report.failures.push(`${what}${detail === undefined ? '' : ` (${detail})`}`);
    }
  };
  const shot = (name) => driver.screenshot(path.join(options.outDirectory, `${name}.png`));
  const until = async (what, probe) => {
    const outcome = await pollUntil({ what, read: probe, until: (value) => Boolean(value), pollIntervalMs: POLL_MS, pollCountMax: WAIT_MS_MAX / POLL_MS });
    if (outcome.kind === 'reached') {
      return outcome.value;
    }
    report.failures.push(`never happened: ${what}`);
    return undefined;
  };
  const pointOf = (finder) =>
    driver.evaluate(
      `(() => { const e = (${finder}); if (!e) return undefined; e.scrollIntoView({ block: 'nearest' }); const r = e.getBoundingClientRect(); return r.width > 0 ? { x: Math.round(r.left + Math.min(r.width / 2, 60)), y: Math.round(r.top + r.height / 2) } : undefined; })()`,
    );
  let step = 'start';
  const press = async (finder, label) => {
    step = label;
    const point = await until(`${label}: on screen`, () => pointOf(finder));
    if (point === undefined) {
      throw new Error(`${label}: never on screen`);
    }
    await driver.pointerPress(point, { label });
  };
  // Waits until the editor's scroll position and band stop moving: the reveal scrolls twice (the second two frames
  // after the first), so a read before that lands sees the first scroll's position. Only the geometry is compared,
  // not the fill, which the fade animates on every poll.
  const steadyEditor = (what) =>
    waitForSteady({
      what,
      read: async () => {
        const state = await editorState();
        return state === undefined
          ? undefined
          : { path: state.path, scrollTop: state.scrollTop, banded: state.banded, bandTop: state.bandTop, bandBottom: state.bandBottom };
      },
      until: (value) => value !== undefined,
    });
  const row = (spec) => `[...document.querySelectorAll('.fm-row')].find((r) => r.textContent.includes(${JSON.stringify(spec)}))?.querySelector('.fm-row-main')`;
  // What the editor shows now: the banded lines' text, where they sit in the scroller, and the first line in view.
  const editorState = () =>
    driver.evaluate(`(() => {
      const scroller = [...document.querySelectorAll('.files-editor-body .cm-scroller')].find((each) => each.getClientRects().length > 0);
      if (!scroller) return undefined;
      const body = scroller.closest('.files-editor-body');
      const box = scroller.getBoundingClientRect();
      // Every ancestor of the editor stays where it was: only the editor's own scroller moves.
      let ancestorsScrolled = 0;
      for (let node = scroller.parentElement; node; node = node.parentElement) {
        ancestorsScrolled += node.scrollTop;
      }
      ancestorsScrolled += (document.scrollingElement || document.documentElement).scrollTop;
      const banded = [...body.querySelectorAll('.cm-reveal-flash, .cm-reveal-still')];
      const first = banded[0] ? banded[0].getBoundingClientRect() : undefined;
      const last = banded.length ? banded[banded.length - 1].getBoundingClientRect() : undefined;
      const path = (document.querySelector('.files-editor-path') || document.querySelector('.files-editor-name') || {}).textContent || '';
      return {
        path,
        ancestorsScrolled,
        scrollTop: scroller.scrollTop,
        banded: banded.map((line) => line.textContent),
        bandTop: first ? Math.round(first.top - box.top) : undefined,
        bandBottom: last ? Math.round(last.bottom - box.top) : undefined,
        viewHeight: Math.round(box.height),
        fill: banded[0] ? getComputedStyle(banded[0]).backgroundColor : undefined,
      };
    })()`);
  const pagePath = path.join(project, 'src', 'pages', 'index.astro');
  try {
    fs.mkdirSync(path.join(project, 'src', 'utils'), { recursive: true });
    fs.writeFileSync(path.join(project, 'src', 'utils', 'revealShort.ts'), SHORT_MODULE);
    fs.writeFileSync(path.join(project, 'src', 'utils', 'revealLong.ts'), LONG_MODULE);
    fs.writeFileSync(path.join(project, 'src', 'utils', 'revealBarrel.ts'), BARREL_MODULE);
    const page = fs.readFileSync(pagePath, 'utf8');
    fs.writeFileSync(pagePath, page.replace('---\n', `---\n${IMPORTS}\n`));
    await driver.waitForApp();
    await driver.setPageFocus('focused');
    await installRecorder(driver.contents);
    await press(`document.querySelector('.frontmatter-node')`, 'the Frontmatter row');
    // The Frontmatter panel is the right side's Settings tab.
    await press(`[...document.querySelectorAll('button, [role="tab"]')].find((b) => b.textContent.trim() === 'Settings')`, 'the Settings tab');
    await until('the Other files section lists the short module', () => pointOf(row('@/utils/revealShort.ts')));
    await driver.settle();
    await shot('0-frontmatter-panel');

    // 1. A short documented function deep in its file: centred, doc comment included.
    await press(row('@/utils/revealShort.ts'), 'the getServices row');
    const short = await until('the band on getServices', async () => {
      const state = await editorState();
      return state && state.banded.length > 0 && /revealShort/.test(state.path) ? state : undefined;
    });
    // Read once the reveal's second scroll (two frames after the first) has landed.
    await steadyEditor('the getServices reveal stops scrolling');
    const shortNow = await editorState();
    await shot('1-short-band');
    // The fade holds the full fill for its first 40% (codeRevealFlash.ts), so the screenshot waits for every banded
    // line's own animation to pass halfway rather than guessing how long that takes. A still band (reduced motion)
    // has no animation, and a band already gone has nothing left to wait for: both hold at once.
    await until('the getServices band has begun to fade', () =>
      driver.evaluate(
        `document.getAnimations().filter((animation) => animation.animationName === 'cm-reveal-flash').every((animation) => (animation.effect?.getComputedTiming().progress ?? 1) >= 0.5)`,
      ),
    );
    await shot('1b-short-fading');
    if (short !== undefined && shortNow !== undefined) {
      report.notes.push(`short: ${JSON.stringify(shortNow)}`);
      check('the band starts on the doc comment', shortNow.banded[0] === '/**', JSON.stringify(shortNow.banded));
      check('the band ends on the closing brace', shortNow.banded[shortNow.banded.length - 1] === '}', JSON.stringify(shortNow.banded));
      check('the band covers the whole declaration (8 lines)', shortNow.banded.length === 8, String(shortNow.banded.length));
      const middle = (shortNow.bandTop + shortNow.bandBottom) / 2;
      check('the band sits near the middle of the view', Math.abs(middle - shortNow.viewHeight / 2) < shortNow.viewHeight * 0.1, JSON.stringify(shortNow));
      check('the file scrolled', shortNow.scrollTop > 0, String(shortNow.scrollTop));
      check('nothing around the editor scrolled', shortNow.ancestorsScrolled === 0, String(shortNow.ancestorsScrolled));
    }
    const faded = await until('the band clears', async () => {
      const state = await editorState();
      return state && state.banded.length === 0 ? state : undefined;
    });
    check('the band clears on its own', faded !== undefined);
    await driver.settle();
    await shot('2-short-after-fade');

    // 2. The same row again, the file already open: it reveals again.
    await press(row('@/utils/revealShort.ts'), 'the getServices row again');
    const again = await until('the band again', async () => {
      const state = await editorState();
      return state && state.banded.length > 0 ? state : undefined;
    });
    check('asking again for the open file reveals again', again !== undefined);
    await until('the band clears again', async () => {
      const state = await editorState();
      return state && state.banded.length === 0 ? state : undefined;
    });

    // 3. A long function: its start at the top of the view, banded through its end.
    await press(row('@/utils/revealLong.ts'), 'the buildCatalog row');
    const long = await until('the band on buildCatalog', async () => {
      const state = await editorState();
      return state && state.banded.length > 0 && /revealLong/.test(state.path) ? state : undefined;
    });
    await steadyEditor('the buildCatalog reveal stops scrolling');
    const longNow = await editorState();
    await shot('3-long-band');
    if (long !== undefined && longNow !== undefined) {
      report.notes.push(`long: ${JSON.stringify({ ...longNow, banded: longNow.banded.length })}`);
      check('the long band starts on its comment', longNow.banded[0] === '// The whole catalog, grouped.', longNow.banded[0]);
      check('the long band starts near the top of the view', longNow.bandTop >= 0 && longNow.bandTop < 80, String(longNow.bandTop));
      check('nothing around the editor scrolled for a long range', longNow.ancestorsScrolled === 0, String(longNow.ancestorsScrolled));
    }

    // 4. A barrel's re-export: the file opens at the top, no band, no notice.
    await press(row('@/utils/revealBarrel.ts'), 'the remoteThing row');
    const barrel = await until('the barrel open', async () => {
      const state = await editorState();
      return state && /revealBarrel/.test(state.path) ? state : undefined;
    });
    // The barrel's file has opened; read it once nothing in the editor moves any more, so a late scroll or band
    // would be seen by the checks below.
    await steadyEditor('the barrel file stops changing');
    const barrelState = await editorState();
    await shot('4-barrel-top');
    if (barrel !== undefined && barrelState !== undefined) {
      check('a barrel opens at the top', barrelState.scrollTop === 0, String(barrelState.scrollTop));
      check('a barrel bands nothing', barrelState.banded.length === 0, JSON.stringify(barrelState.banded));
      const toasts = await driver.evaluate(`document.querySelectorAll('.toast').length`);
      check('a barrel says nothing', toasts === 0, String(toasts));
    }

    // 5. A Variables row opens the frontmatter in the code window on the variable's declaration, banded.
    await press(`document.querySelector('[data-fm-variable="fillerRows"] .fm-row-main')`, 'the fillerRows row');
    const variable = await until('the band on fillerRows', () =>
      driver.evaluate(`(() => {
        const banded = [...document.querySelectorAll('.code-window-body .cm-reveal-flash, .code-window-body .cm-reveal-still')].map((line) => line.textContent);
        return banded.length > 0 ? banded : undefined;
      })()`),
    );
    // Screenshot once the code window's reveal has stopped scrolling and its band is the same from poll to poll.
    await waitForSteady({
      what: 'the fillerRows reveal stops scrolling',
      read: () =>
        driver.evaluate(`(() => {
          const scroller = document.querySelector('.code-window-body .cm-scroller');
          const banded = [...document.querySelectorAll('.code-window-body .cm-reveal-flash, .code-window-body .cm-reveal-still')].map((line) => line.textContent);
          return scroller ? { scrollTop: scroller.scrollTop, banded } : undefined;
        })()`),
      until: (value) => value !== undefined && value.banded.length > 0,
    });
    await shot('5-variable-band');
    if (variable !== undefined) {
      report.notes.push(`variable: ${JSON.stringify(variable)}`);
      check('the variable band ends on its declaration', /^const fillerRows = /.test(variable[variable.length - 1] ?? ''), JSON.stringify(variable));
      check('the variable band starts on its comment', /^\/\//.test(variable[0] ?? ''), JSON.stringify(variable));
    }
  } catch (error) {
    report.failures.push(`the run threw at "${step}": ${String(error && error.stack ? error.stack : error)}`);
    await shot('failure').catch(() => undefined);
  }
  fs.writeFileSync(path.join(options.outDirectory, 'report.json'), JSON.stringify(report, undefined, 1));
  return 0;
}

module.exports = { runInElectron };

if (process.versions.electron === undefined) {
  orchestrate().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}
