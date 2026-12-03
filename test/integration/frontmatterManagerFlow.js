// Goal: the Frontmatter manager works in the real app: with the page's Frontmatter row selected, the Settings panel
// lists the page's assets (with thumbnails), components, other files and variables, and its rename, reorder, delete
// consent, switch pickers, list editing and read-only "Set in code" rows behave on a real page, narrow and wide.
//
// Method: a copy of the Studio fixture's Lumos site in a temporary directory (never the owner's projects), with its
// home page replaced by one that imports assets, components, code, data, styles and packages and declares data and
// computed variables. The built app is launched by Playwright with a mock keychain, a temporary user data directory
// and hidden windows (test/helpers/hiddenFlowPreload.js). Each step is driven through the panel, the page file is
// read back from disk after each write, and a screenshot is taken. Outside the gate (it starts the dev server):
// `node test/integration/frontmatterManagerFlow.js <screenshot directory>`.
const assert = require('node:assert/strict');
const childProcess = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { repoPath } = require('../helpers/sources.js');
const { _electron: electron } = require(repoPath('studio/node_modules/playwright'));

const SHOTS = path.resolve(process.argv[2] ?? path.join(os.tmpdir(), 'stacki-frontmatter-manager'));
const SITE = repoPath('studio/test/fixtures/site');
const WAIT_MS = 60_000;
const POLL_MS = 100;
const POLLS_MAX = 600;

const PAGE = `---
import Layout from "@/layouts/BaseLayout.astro";
import Section from "@/components/wrapper/Section.astro";
import Heading from "@/components/typography/Heading.astro";
import Paragraph from "@/components/typography/Paragraph.astro";
import arrow from "@/assets/icons/arrow.svg";
import check from "@/assets/icons/check.svg";
import inline1 from "@/assets/images/home/inline-1.jpg";
import { SITE_NAME } from "@/consts.ts";
import { slug } from "@/utils/slug.ts";
import posts from "@/data/blog-posts.json" with { type: "json" };
import "../styles/patterns.css";
import { z } from "astro/zod";
import { getImage } from "astro:assets";

// The roles a visitor can pick.
const options = ["Designer", "Developer", "Manager"];
const team = [
  { name: "Ada", role: "Lead" },
  { name: "Grace", role: "Engineer" },
];
const count = 3;
const featured = true;
const doubled = count * 2;
const services = await Promise.resolve(posts.length);
const schema = z.string();
---
<Layout theme="dark">
  <Section>
    <Heading tag="h1">{SITE_NAME}</Heading>
    <Paragraph>{slug("Hello World")} {doubled} {services}</Paragraph>
    <img src={arrow.src} alt="" width="24" height="24" />
    <img src={check.src} alt="" width="24" height="24" />
    <img src={inline1.src} alt="" width="120" />
    <ul>{options.map((arrow) => <li>{arrow}</li>)}</ul>
    <ul>{team.map((member) => <li>{member.name}: {member.role}</li>)}</ul>
    {featured && <p>Featured</p>}
  </Section>
  <Section>
    <Paragraph>{typeof getImage} {schema ? "schema" : ""}</Paragraph>
  </Section>
</Layout>
`;

function writeFixture(project) {
  fs.mkdirSync(project, { recursive: true });
  fs.cpSync(path.join(SITE, 'src'), path.join(project, 'src'), { recursive: true });
  fs.cpSync(path.join(SITE, 'public'), path.join(project, 'public'), { recursive: true });
  for (const file of ['package.json', 'astro.config.mjs', 'tsconfig.json']) {
    fs.copyFileSync(path.join(SITE, file), path.join(project, file));
  }
  const cloned = childProcess.spawnSync('cp', ['-c', '-R', path.join(SITE, 'node_modules'), path.join(project, 'node_modules')], { stdio: 'inherit' });
  assert.equal(cloned.status, 0, 'the fixture packages were cloned');
  fs.mkdirSync(path.join(project, 'src/assets/images/home'), { recursive: true });
  fs.copyFileSync(path.join(SITE, 'public/og-image.jpg'), path.join(project, 'src/assets/images/home/inline-1.jpg'));
  fs.copyFileSync(path.join(SITE, 'public/og-image.jpg'), path.join(project, 'src/assets/images/home/hero.jpg'));
  fs.writeFileSync(path.join(project, 'src/pages/index.astro'), PAGE);
}

function electronEnvironment() {
  const environment = { ...process.env };
  delete environment.ELECTRON_RUN_AS_NODE;
  return environment;
}

async function waitFor(check, what) {
  for (let poll = 0; poll < POLLS_MAX; poll++) {
    if (await check()) {
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, POLL_MS));
  }
  throw new Error(`Timed out waiting for ${what}`);
}

(async () => {
  fs.mkdirSync(SHOTS, { recursive: true });
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-frontmatter-')));
  const project = path.join(root, 'site');
  writeFixture(project);
  const pageFile = path.join(project, 'src/pages/index.astro');
  const page = () => fs.readFileSync(pageFile, 'utf8');
  const app = await electron.launch({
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
  const results = { steps: [] };
  let window;
  const shot = async (name, options = { reset: true }) => {
    if (!options.reset) {
      await window.screenshot({ path: path.join(SHOTS, name) });
      return;
    }
    // A toast stack taller than the window lets the document scroll; the shot is of the window as laid out.
    await window.evaluate(() => {
      for (const element of [document.scrollingElement, document.body, document.getElementById('root')]) {
        if (element) {
          element.scrollTop = 0;
        }
      }
    });
    await window.screenshot({ path: path.join(SHOTS, name) });
  };
  const step = (name) => results.steps.push(name);
  try {
    window = await app.firstWindow();
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setSize(1600, 1000));
    window.on('console', (message) => {
      if (message.type() === 'error') {
        results.consoleErrors = [...(results.consoleErrors ?? []), message.text().slice(0, 300)];
      }
    });
    const canvas = window.frameLocator('.preview-frame-wrap iframe').first();
    await canvas.locator('body').waitFor({ timeout: WAIT_MS });
    // The rail button toggles its panel: pressed only when the Navigator is not already open.
    await window.waitForTimeout(1500);
    if ((await window.locator('.frontmatter-node').count()) === 0) {
      await window.locator('[data-rail-id="navigator"]').click();
    }
    await window.locator('.frontmatter-node').waitFor({ timeout: WAIT_MS });
    await window.locator('.frontmatter-node').click();
    await window.getByText('Settings', { exact: true }).first().click();
    await window.locator('.fm-manager').waitFor({ timeout: WAIT_MS });
    await waitFor(async () => (await window.locator('.fm-thumb img').count()) >= 2, 'thumbnails');
    await shot('01-sections.png');
    step('sections');

    // Rename an asset through its menu: the import and every read change, the loop's own `arrow` does not.
    await window.locator('.fm-row[aria-label="arrow"]').hover();
    await window.locator('.fm-row[aria-label="arrow"] .more-menu-button').click();
    await window.getByRole('menuitem', { name: 'Rename' }).click();
    await window.locator('.fm-row-rename').fill('arrowIcon');
    await shot('02-rename.png');
    await window.locator('.fm-row-rename').press('Enter');
    await waitFor(async () => page().includes('import arrowIcon from'), 'the rename on disk');
    assert.ok(page().includes('<img src={arrowIcon.src}'));
    assert.ok(page().includes('{options.map((arrow) => <li>{arrow}</li>)}'), 'the shadowed loop name stays');
    step('rename');

    // A rename to a taken name is refused with a toast, and nothing is written.
    const before = page();
    await window.locator('.fm-row[aria-label="check"]').focus();
    await window.keyboard.press('F2');
    await window.locator('.fm-row-rename').fill('inline1');
    await window.locator('.fm-row-rename').press('Enter');
    await window.locator('.toast, [role="alert"]', { hasText: 'already used' }).first().waitFor({ timeout: WAIT_MS });
    await shot('03-rename-refused.png');
    assert.equal(page(), before, 'A refused rename writes nothing');
    step('rename-refused');

    // Reorder: Alt+Down on the first variable moves it below `team`.
    await window.locator('.fm-row[aria-label="options"]').focus();
    await window.keyboard.press('Alt+ArrowDown');
    await waitFor(async () => page().indexOf('const options') > page().indexOf('const team'), 'the move on disk');
    step('reorder');
    // A drag in progress, for the screenshot: press on a row's grip and move.
    const grip = window.locator('.fm-row[aria-label="check"] .fm-row-grip');
    const box = await window.locator('.fm-row[aria-label="check"]').boundingBox();
    await window.locator('.fm-row[aria-label="check"]').hover();
    await grip.hover();
    await window.mouse.down();
    await window.mouse.move(box.x + 20, box.y + box.height * 2.2, { steps: 8 });
    await shot('04-drag-in-progress.png');
    await window.mouse.up();
    await waitFor(async () => page().indexOf('import check') > page().indexOf('import inline1'), 'the dragged import on disk');
    step('drag');

    // A move that would put a read before its declaration is refused.
    const moving = page();
    await window.locator('.fm-row[aria-label="doubled"]').focus();
    await window.keyboard.press('Alt+ArrowUp');
    await waitFor(async () => page().indexOf('const doubled') < page().indexOf('const featured'), 'doubled above featured');
    await window.waitForTimeout(400);
    await window.locator('.fm-row[aria-label="doubled"]').focus();
    await window.keyboard.press('Alt+ArrowUp');
    await window.locator('.toast, [role="alert"]', { hasText: 'has to stay above' }).first().waitFor({ timeout: WAIT_MS });
    assert.equal(page().indexOf('const doubled') > page().indexOf('const count'), true);
    step('reorder-refused');
    void moving;

    // Delete consent for a used component: it lists the instances.
    await window.locator('.fm-row[aria-label="Paragraph"]').hover();
    await window.locator('.fm-row[aria-label="Paragraph"] .more-menu-button').click();
    await window.getByRole('menuitem', { name: 'Delete' }).click();
    await window.getByRole('dialog').or(window.getByRole('alertdialog')).first().waitFor({ timeout: WAIT_MS });
    await window.waitForTimeout(700);
    await shot('05-delete-consent.png');
    await window.keyboard.press('Escape');
    assert.ok(page().includes('<Paragraph>'), 'Cancel deletes nothing');
    step('delete-consent');

    // Switch asset: the asset picker opens in a pop-up.
    await window.locator('.fm-row[aria-label="check"]').hover();
    await window.locator('.fm-row[aria-label="check"] .more-menu-button').click();
    await window.getByRole('menuitem', { name: 'Switch asset…' }).click();
    await window.waitForTimeout(1500);
    await shot('06-switch-asset-picker.png');
    await window.keyboard.press('Escape');
    step('switch-asset');

    // Switch component: the component picker beside its row.
    await window.locator('.fm-row[aria-label="Heading"]').hover();
    await window.locator('.fm-row[aria-label="Heading"] .more-menu-button').click();
    await window.getByRole('menuitem', { name: 'Switch component…' }).click();
    await window.locator('.fm-picker').waitFor({ timeout: WAIT_MS });
    await window.waitForTimeout(600);
    await shot('07-switch-component.png', { reset: false });
    await window.locator('.fm-picker-row', { hasText: 'Eyebrow' }).first().click();
    await window.waitForTimeout(800);
    await shot('08-switch-component-consent.png');
    const dialog = window.getByRole('dialog').or(window.getByRole('alertdialog'));
    if ((await dialog.count()) > 0) {
      await window.keyboard.press('Escape');
    }
    step('switch-component');

    // Variables: the list of words with Add item, the list of objects, and a read-only computed value.
    await window.locator('.fm-variable', { hasText: 'options' }).first().scrollIntoViewIfNeeded();
    await shot('09-variables.png');
    await window.locator('.fm-variable', { hasText: 'options' }).locator('.list-field-add').click();
    await window.waitForTimeout(400);
    await window.keyboard.type('Writer');
    await window.keyboard.press('Escape');
    await waitFor(async () => page().includes('"Manager", "Writer"]'), 'the new item on disk');
    step('add-item');
    await window.locator('.fm-variable', { hasText: 'team' }).first().scrollIntoViewIfNeeded();
    await shot('10-object-list.png');
    await window.locator('.fm-variable:has(.fm-row[aria-label="services"])').scrollIntoViewIfNeeded();
    await window.locator('.fm-variable:has(.fm-row[aria-label="services"]) .fm-code-expression').hover();
    await window.waitForTimeout(800);
    await shot('11-set-in-code.png');
    step('variables');

    // Narrow and wide.
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setSize(1100, 900));
    await window.waitForTimeout(600);
    await window.locator('.fm-manager').scrollIntoViewIfNeeded();
    await shot('12-narrow.png');
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setSize(1900, 1100));
    await window.waitForTimeout(600);
    await shot('13-wide.png');
    step('sizes');
    results.page = page();
  } catch (error) {
    results.error = String(error && error.stack ? error.stack : error);
    await shot('error.png').catch(() => undefined);
    results.page = page();
  } finally {
    await app.close().catch(() => undefined);
    fs.rmSync(root, { recursive: true, force: true });
  }
  console.log(`RESULT ${JSON.stringify(results, undefined, 2)}`);
  console.log(`Screenshots: ${SHOTS}`);
  console.log(results.error === undefined ? 'PASS' : 'FAIL');
  process.exitCode = results.error === undefined ? 0 : 1;
})();
