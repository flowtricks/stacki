// Goal: the Frontmatter panel reads as one calm, dense list in the Props panel's language, at the right panel's least
// width (322px) and a common one (380px). Every section's rows are one row style at the Navigator's density; a list's
// items and its Add item share one left edge under the variable's name; an object's fields are stacked Props fields
// (label above a full-width input); a switch sits on its name's row at the right edge; variable cards are one gap
// apart; lists and objects open like a disclosure from one summary row; section header icons and chevrons sit in the
// rows' columns; a sub-group's label is a small muted heading; Edit code is a compact header action, not a full-width blue
// button; no filled box sits inside another; nothing runs past the panel; and an asset row being replaced shows the
// selected fill.
//
//   node test/renderer/props/frontmatterPanelChromium.test.js
//
// Method: run under the Electron binary, because only Chromium lays the panel out. The page is parsed in Node by the
// app's own parser (#dist, built by the gate) and handed to a harness that bundles the real FrontmatterPanel and
// manager with the app's styles, in a panel box of each width. The probe waits (once per animation frame, bounded)
// for the panel to hold still, then reads boxes and fills. Screenshots go to node_modules/.stacki-test/frontmatter-panel/.
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { buildSync } = require('esbuild');
const { repoPath } = require('../../helpers/sources.js');
const { parsePage } = require('#dist/electron/parse/astroParser.js');

const WIDTHS_PX = [322, 380];
// The Navigator's row height, the density the manager's rows match.
const NAVIGATOR_ROW_PX = 28;

const PAGE = `---
import Section from "@/components/wrapper/Section.astro";
import FaqSection from "@/components/FaqSection.astro";
import inline1 from "@/assets/images/inline1.jpg";
import inline2 from "@/assets/images/inline2.jpg";
import { getServices } from "@/utils/content.ts";
import settings from "./sitemap.settings.json" with { type: "json" };
const title = "Locations";
const hours = ["Mon", "Tue", "Wed", "Thu", "Fri"];
const contact = { name: "Front desk", phone: "555 0100" };
const open = true;
---
<Section><img src={inline1.src} alt="" /><img src={inline2.src} alt="" />{title}{hours.join(", ")}{contact.name}{open && "Open"}{getServices}{settings}</Section>
<FaqSection />
`;

const HARNESS = (file) => `
import { createRoot } from 'react-dom/client';
import './src/app/styles.css';
import './src/features/style/tokens.css';
import { FrontmatterPanel } from './src/features/props/SourcePanels';
const file = ${JSON.stringify(file)};
const noop = () => undefined;
const host = {
  file,
  pagePath: 'src/pages/locations.astro',
  components: [],
  apply: () => undefined,
  resolve: async (spec) => (spec.startsWith('@/') ? 'src/' + spec.slice(2) : undefined),
  readText: async () => undefined,
  findFiles: async () => [],
  thumbnailPath: () => undefined,
  openFile: noop,
  openPackages: noop,
  openExternal: noop,
  selectNode: noop,
  openCode: noop,
};
const root = createRoot(document.getElementById('panel'));
root.render(<FrontmatterPanel frontmatterManager={host} onOpenCode={noop} projectPath="/project" frontmatterSource="" />);
`;

const HOST =
  '<!doctype html><html class="theme-dark"><head><meta charset="utf-8"><link rel="stylesheet" href="harness.css">' +
  '<style>html,body{margin:0;background:#111;height:100%}#panel{position:fixed;top:0;right:0;bottom:0;display:flex;flex-direction:column;background:var(--bg-panel)}</style></head>' +
  '<body><div id="panel"></div>' +
  '<script>window.avb=new Proxy({},{get:()=>async()=>({ok:false,error:{code:"x",message:"x"}})});</script><script src="harness.js"></script></body></html>';

const MEASURE = `new Promise((resolve) => {
  let frames = 0;
  let last = '';
  const box = (element) => element.getBoundingClientRect();
  const fill = (element) => { const match = /rgba?\\(([^)]+)\\)/.exec(getComputedStyle(element).backgroundColor); const parts = match ? match[1].split(',').map(parseFloat) : [0, 0, 0, 0]; return parts.length > 3 ? parts[3] : 1; };
  const measure = () => {
    frames += 1;
    const panel = document.getElementById('panel');
    const shape = panel.scrollHeight + ':' + panel.querySelectorAll('*').length;
    if (shape === last && document.fonts.status === 'loaded' && panel.querySelector('.fm-manager') !== null) {
      const limit = box(panel).right;
      const wide = [...panel.querySelectorAll('*')].filter((element) => box(element).right > limit + 0.5).slice(0, 8).map((element) => element.tagName.toLowerCase() + '.' + String(element.className).split(' ').join('.'));
      // A row's surface: its own fill, or the variable card it sits on.
      const rows = [...panel.querySelectorAll('.fm-row')].map((row) => ({ height: box(row).height, filled: fill(row) > 0 || (row.closest('.fm-variable') !== null && fill(row.closest('.fm-variable')) > 0), left: box(row).left }));
      const centre = (element) => { const rect = box(element); return rect.left + rect.width / 2; };
      // An asset row's picture tile against its row: room above and below, centred on the row's middle.
      const thumbs = [...panel.querySelectorAll('.fm-row .fm-thumb')].map((thumb) => {
        const tile = box(thumb);
        const row = box(thumb.closest('.fm-row'));
        return { above: tile.top - row.top, below: row.bottom - tile.bottom, height: tile.height, width: tile.width, rowHeight: row.height, off: Math.abs(tile.top + tile.height / 2 - (row.top + row.height / 2)) };
      });
      const headerIcons = [...panel.querySelectorAll('.panel-block-icon svg')].map(centre);
      const rowIcons = [...panel.querySelectorAll('.fm-row-leading svg, .fm-row-leading .fm-thumb')].map(centre);
      const headerChevrons = [...panel.querySelectorAll('.panel-block-chevron svg')].map(centre);
      const rowChevrons = [...panel.querySelectorAll('.fm-row-grip.is-chevron svg')].map(centre);
      const expanded = [...panel.querySelectorAll('.fm-variable .fm-row[aria-expanded="true"]')].length;
      const summaries = [...panel.querySelectorAll('.fm-row-summary')].map((summary) => summary.textContent);
      const variable = (name) => panel.querySelector('[data-fm-variable="' + name + '"]');
      const nameLeft = (name) => box(variable(name).querySelector('.fm-row-name')).left;
      if (expanded === 0) {
        resolve({ collapsed: true, wide, rows, thumbs, headerIcons, rowIcons, headerChevrons, rowChevrons, summaries, valueRows: panel.querySelectorAll('.fm-variable-value').length });
        return;
      }
      const hours = variable('hours');
      const items = [...hours.querySelectorAll('.list-field-row')];
      const itemTexts = items.map((item) => item.querySelector('input, [contenteditable], .list-field-text, .list-scalar') ?? item);
      const add = hours.querySelector('.list-field-add');
      const addLabel = add === null ? null : [...add.childNodes].find((node) => node.nodeType === 3 && node.textContent.trim() !== '') ?? add.querySelector('span:last-child');
      const range = document.createRange();
      const textLeft = (node) => { if (node.nodeType === 3) { range.selectNodeContents(node); return range.getBoundingClientRect().left; } return box(node).left; };
      const contact = variable('contact');
      const fields = [...contact.querySelectorAll('.props-field, .object-field-row, .object-field-entry')];
      const contactLabels = [...contact.querySelectorAll('.fm-variable-value label, .fm-variable-value .object-field-key')].map((label) => box(label));
      const contactInputs = [...contact.querySelectorAll('.fm-variable-value input')].map((input) => box(input));
      const open = variable('open');
      const openRow = box(open.querySelector('.fm-row'));
      const toggle = open.querySelector('[role="switch"], .bool-seg, .switch, input[type="checkbox"]');
      const cards = [...panel.querySelectorAll('.fm-variable')];
      const cardGaps = cards.slice(1).map((card, index) => box(card).top - box(cards[index]).bottom);
      const nested = [...panel.querySelectorAll('.fm-manager *')].filter((element) => fill(element) > 0 && element.matches('div, section') && !element.matches('.fm-row, .fm-variable, .fm-thumb, .asset-thumb, .bool-seg, .fm-row *, .fm-picker *, .dd-trigger, .dd-trigger *') && element.parentElement.closest('.fm-variable, .fm-row') !== null).map((element) => element.className);
      const editCode = [...panel.querySelectorAll('button')].find((button) => button.textContent.includes('Edit code'));
      const editStyle = editCode === undefined ? undefined : getComputedStyle(editCode);
      const groupLabels = [...panel.querySelectorAll('.fm-group-label')].map((label) => ({ size: parseFloat(getComputedStyle(label).fontSize), left: box(label).left }));
      resolve({
        scrollWidth: panel.scrollWidth, clientWidth: panel.clientWidth, wide, rows,
        nameLeft: nameLeft('hours'),
        itemLefts: itemTexts.map((item) => { const text = [...item.childNodes].find((node) => node.nodeType === 3 && node.textContent.trim() !== ''); return text === undefined ? box(item).left : textLeft(text); }),
        addLeft: addLabel === null || addLabel === undefined ? undefined : textLeft(addLabel),
        itemHeights: items.map((item) => box(item).height),
        contactLabels: contactLabels.map((rect) => ({ left: rect.left, top: rect.top, bottom: rect.bottom })),
        contactInputs: contactInputs.map((rect) => ({ left: rect.left, top: rect.top, right: rect.right, width: rect.width })),
        contactNameLeft: nameLeft('contact'),
        contactRight: box(contact).right,
        openRow: { top: openRow.top, bottom: openRow.bottom, right: openRow.right },
        toggle: toggle === null ? undefined : { top: box(toggle).top, bottom: box(toggle).bottom, right: box(toggle).right },
        openValue: open.querySelector('.fm-variable-value') === null ? 0 : box(open.querySelector('.fm-variable-value')).height,
        cardGaps, nested,
        editCode: editCode === undefined ? undefined : { width: box(editCode).width, height: box(editCode).height, background: editStyle.backgroundColor, panelWidth: box(panel).width },
        groupLabels,
      });
      return;
    }
    last = shape;
    if (frames > 600) { resolve({ error: 'the panel did not settle' }); return; }
    requestAnimationFrame(step);
  };
  const step = () => { try { measure(); } catch (error) { resolve({ error: String((error && error.stack) || error) }); } };
  requestAnimationFrame(step);
})`;

// Presses the list's and the object's rows, as a person opens and closes them.
const TOGGLE = "for (const name of ['hours', 'contact']) document.querySelector('[data-fm-variable=\"' + name + '\"] .fm-row-main').click()";

const PROBE = (directory) => `
const { app, BrowserWindow } = require('electron');
const { capturePageRetrying } = require(${JSON.stringify(repoPath('test/helpers/capturePage.js'))});
const fs = require('fs');
const path = require('path');
const DIRECTORY = ${JSON.stringify(directory)};
const WIDTHS = ${JSON.stringify(WIDTHS_PX)};
const MEASURE = ${JSON.stringify(MEASURE)};
const TOGGLE = ${JSON.stringify(TOGGLE)};
app.on('window-all-closed', () => {});
app.whenReady().then(async () => {
  const results = [];
  const win = new BrowserWindow({ show: false, width: 420, height: 1100, webPreferences: { backgroundThrottling: false } });
  try {
    await win.loadFile(path.join(DIRECTORY, 'host.html'));
    for (const width of WIDTHS) {
      await win.webContents.executeJavaScript('document.getElementById("panel").style.width = "' + width + 'px"');
      const collapsed = await win.webContents.executeJavaScript(MEASURE);
      fs.writeFileSync(path.join(DIRECTORY, 'collapsed-' + width + '.png'), (await capturePageRetrying(win.webContents)).toPNG());
      results.push({ width, ...collapsed });
      // Opens the list and the object by a press on their rows, as a person would.
      await win.webContents.executeJavaScript(TOGGLE);
      const measured = await win.webContents.executeJavaScript(MEASURE);
      fs.writeFileSync(path.join(DIRECTORY, 'width-' + width + '.png'), (await capturePageRetrying(win.webContents)).toPNG());
      results.push({ width, ...measured });
      await win.webContents.executeJavaScript(TOGGLE);
    }
    console.log('RESULT ' + JSON.stringify({ results }));
  } catch (error) {
    console.log('RESULT ' + JSON.stringify({ error: String((error && error.stack) || error) }));
  }
  app.exit(0);
});
`;

// Closed: lists and objects are one row each with their summary, nothing under them; every section header's icon and
// chevron sit in the rows' icon and chevron columns.
// An asset row's thumbnail is a small tile with breathing room inside its row, never as tall as the row (owner report:
// the picture touched the row card's top and bottom edges).
function checkThumbs(at, thumbs) {
  const failures = [];
  if (thumbs.length === 0) {
    failures.push(`${at}: no asset row drew its picture tile`);
  }
  for (const thumb of thumbs) {
    if (thumb.height >= thumb.rowHeight || thumb.above < 4 - 0.5 || thumb.below < 4 - 0.5 || thumb.off > 0.5 || Math.abs(thumb.width - thumb.height) > 0.5) {
      failures.push(`${at}: an asset thumbnail is not a centred square with 4px above and below: ${JSON.stringify(thumb)}`);
    }
  }
  return failures;
}

function checkCollapsed(result) {
  const failures = checkThumbs(`${result.width}px closed`, result.thumbs);
  const at = `${result.width}px closed`;
  const near = (left, right) => Math.abs(left - right) <= 0.5;
  if (result.wide.length > 0) {
    failures.push(`${at}: wider than the panel: ${result.wide.join(', ')}`);
  }
  if (result.valueRows !== 0) {
    failures.push(`${at}: ${result.valueRows} values are open at first`);
  }
  if (result.summaries.join(',') !== '5 items,2 fields') {
    failures.push(`${at}: the closed rows say ${result.summaries.join(', ')}`);
  }
  const icon = result.rowIcons[0];
  for (const centre of [...result.headerIcons, ...result.rowIcons]) {
    if (!near(centre, icon)) {
      failures.push(`${at}: an icon is centred at ${centre}, not the rows' icon column ${icon}`);
    }
  }
  for (const centre of [...result.headerChevrons, ...result.rowChevrons]) {
    if (!near(centre, result.headerChevrons[0])) {
      failures.push(`${at}: a chevron is centred at ${centre}, not ${result.headerChevrons[0]}`);
    }
  }
  for (const row of result.rows) {
    if (row.height > NAVIGATOR_ROW_PX + 0.5) {
      failures.push(`${at}: a row is ${row.height}px tall, over the Navigator's ${NAVIGATOR_ROW_PX}px`);
    }
  }
  return failures;
}

function check(result) {
  if (result.collapsed === true) {
    return checkCollapsed(result);
  }
  const failures = [];
  const at = `${result.width}px`;
  const near = (left, right) => Math.abs(left - right) <= 0.5;
  if (result.scrollWidth > result.clientWidth || result.wide.length > 0) {
    failures.push(`${at}: wider than the panel: ${result.wide.join(', ')}`);
  }
  for (const row of result.rows) {
    if (row.height > NAVIGATOR_ROW_PX + 0.5) {
      failures.push(`${at}: a row is ${row.height}px tall, over the Navigator's ${NAVIGATOR_ROW_PX}px`);
    }
  }
  const fills = new Set(result.rows.map((row) => row.filled));
  if (fills.size > 1) {
    failures.push(`${at}: rows differ in style, some filled and some not`);
  }
  for (const height of result.itemHeights) {
    if (height > NAVIGATOR_ROW_PX + 0.5) {
      failures.push(`${at}: a list item is ${height}px tall, over ${NAVIGATOR_ROW_PX}px`);
    }
  }
  for (const left of result.itemLefts) {
    if (!near(left, result.nameLeft)) {
      failures.push(`${at}: a list item's text starts at ${left}, not under the name at ${result.nameLeft}`);
    }
  }
  if (result.addLeft === undefined || !near(result.addLeft, result.nameLeft)) {
    failures.push(`${at}: Add item's label starts at ${result.addLeft}, not under the name at ${result.nameLeft}`);
  }
  if (result.contactLabels.length < 2 || result.contactInputs.length < 2) {
    failures.push(`${at}: the object's fields are not labelled inputs (${result.contactLabels.length} labels, ${result.contactInputs.length} inputs)`);
  } else {
    result.contactInputs.forEach((input, index) => {
      const label = result.contactLabels[index];
      if (label === undefined || input.top < label.bottom - 0.5) {
        failures.push(`${at}: field ${index} of the object is not stacked under its label`);
      }
      if (!near(input.left, result.contactNameLeft) || (label !== undefined && !near(label.left, result.contactNameLeft))) {
        failures.push(`${at}: field ${index} of the object does not start under the name (${label?.left}, ${input.left} vs ${result.contactNameLeft})`);
      }
    });
    const right = result.contactInputs[0].right;
    if (result.contactInputs.some((input) => !near(input.right, right))) {
      failures.push(`${at}: the object's inputs are not one width`);
    }
  }
  if (result.toggle === undefined) {
    failures.push(`${at}: the boolean has no switch`);
  } else {
    if (result.toggle.top < result.openRow.top - 0.5 || result.toggle.bottom > result.openRow.bottom + 0.5) {
      failures.push(`${at}: the switch is not on its name's row`);
    }
    if (result.openValue > 0.5) {
      failures.push(`${at}: the boolean still has a value row under its name (${result.openValue}px)`);
    }
    if (result.toggle.right < result.openRow.right - 40) {
      failures.push(`${at}: the switch is not at the row's end`);
    }
  }
  const gaps = result.cardGaps;
  if (gaps.some((gap) => !near(gap, gaps[0]))) {
    failures.push(`${at}: variable cards are not one gap apart: ${gaps.map((gap) => gap.toFixed(1)).join(', ')}`);
  }
  if (result.nested.length > 0) {
    failures.push(`${at}: a filled box inside a card: ${result.nested.join(', ')}`);
  }
  if (result.editCode === undefined) {
    failures.push(`${at}: Edit code is gone (it must stay discoverable)`);
  } else if (result.editCode.width > result.editCode.panelWidth / 2 || result.editCode.height > 26.5 || result.editCode.background === 'rgb(0, 153, 255)') {
    failures.push(`${at}: Edit code is still a big primary button (${JSON.stringify(result.editCode)})`);
  }
  for (const label of result.groupLabels) {
    if (label.size > 11) {
      failures.push(`${at}: a sub-group label is ${label.size}px, not a small heading`);
    }
  }
  return failures;
}

(async () => {
  let electronPath;
  try {
    electronPath = require('electron');
  } catch {
    electronPath = undefined;
  }
  if (typeof electronPath !== 'string') {
    console.log('frontmatter-panel: skipped  [needs the Electron binary]');
    return;
  }
  const directory = repoPath('node_modules/.stacki-test/frontmatter-panel');
  fs.rmSync(directory, { recursive: true, force: true });
  fs.mkdirSync(directory, { recursive: true });
  const parsed = parsePage(PAGE, { locs: true });
  if (parsed.editable !== true) {
    throw new Error(`Assertion failed: the page parses (${parsed.reason})`);
  }
  buildSync({
    stdin: { contents: HARNESS({ source: PAGE, model: parsed.model }), resolveDir: repoPath('.'), loader: 'tsx', sourcefile: 'harness.tsx' },
    bundle: true,
    outfile: path.join(directory, 'harness.js'),
    platform: 'browser',
    format: 'iife',
    jsx: 'automatic',
    logLevel: 'silent',
    loader: { '.woff2': 'file', '.woff': 'file', '.ttf': 'file', '.svg': 'file', '.png': 'file' },
    define: { 'process.env.NODE_ENV': '"production"' },
  });
  fs.writeFileSync(path.join(directory, 'host.html'), HOST);
  const probe = path.join(directory, 'probe.js');
  fs.writeFileSync(probe, PROBE(directory));
  const environment = { ...process.env };
  delete environment.ELECTRON_RUN_AS_NODE;
  const run = spawnSync(electronPath, [probe], { encoding: 'utf8', timeout: 120_000, env: environment, maxBuffer: 16 * 1024 * 1024 });
  const line = (run.stdout || '').split('\n').find((text) => text.startsWith('RESULT '));
  const failures = [];
  if (line === undefined) {
    failures.push(`the browser probe ran\n    ${(run.stderr || run.stdout || '').slice(0, 1500)}`);
  } else {
    const output = JSON.parse(line.slice('RESULT '.length));
    if (output.error !== undefined) {
      failures.push(`the probe ran to the end\n    ${output.error}`);
    } else {
      for (const result of output.results) {
        failures.push(...(result.error === undefined ? check(result) : [`${result.width}px: ${result.error}`]));
      }
    }
  }
  if (failures.length > 0) {
    console.error(`frontmatter-panel: ${failures.length} checks failed\n  ${failures.join('\n  ')}`);
    process.exitCode = 1;
  } else {
    console.log(`frontmatter-panel: passed  [screenshots in ${directory}]`);
  }
})();
