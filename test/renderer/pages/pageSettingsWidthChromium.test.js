// Goal: the Page settings dialog never scrolls sideways, and draws as one surface in the Props panel's field language. Its body holds the Folder dropdown beside a button, and the
// Layout props section holds the Properties panel's editors (a long prop name, a long unbroken value, an image card
// with a long path, the True/False switch, an option dropdown): none of them may make the body wider than the dialog,
// in a narrow window or a wide one.
//
//   node test/renderer/pages/pageSettingsWidthChromium.test.js
//
// Method: run under the Electron binary, because only Chromium lays the dialog out. A harness bundles the real
// PageSettingsDialog and InstancePropFields with styles.css and is loaded in one window, resized to each width in
// turn. For each width the probe waits (polling once per animation frame, bounded) until the dialog has drawn and
// its layout holds still for a frame, then reads the body's scrollWidth and clientWidth and every descendant's right
// edge against the body's, then the design checks: no section is a filled card (no card in the dialog's card), the
// image card is a fill with no border, the URL field, the Folder dropdown and the homepage action are one height, the
// homepage action is one filled row as wide as the fields with its '?' inside, the address stands once under the title,
// the footer ends where the fields end with Delete far from Close, sections stand further apart than fields, and the description
// textarea shows all of its text (no line cut in half). Then one window each for the states whose layout differs: a
// template (its read-only URL name is as wide as every field), a layout with many props in a short window (the body
// scrolls while the header and the footer stay), a deletion being asked about (its button is legible: white on red, never
// the accent) and a role that may change nothing. Nothing waits a fixed time. Screenshots are written to
// node_modules/.stacki-test/page-settings-width/.
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { buildSync } = require('esbuild');
const { repoPath } = require('../../helpers/sources.js');

const WIDTHS_PX = [360, 520, 1200];
const LONG_NAME = 'aVeryLongPropertyNameThatKeepsGoingAndGoingWithoutAnySpaceToBreakAt';

const HARNESS = `
import { createRoot } from 'react-dom/client';
import './src/app/styles.css';
import { PageSettingsDialog } from './src/features/pages/PageSettingsDialog';
import { InstancePropFields } from './src/features/props/PropsPanel';

const page = (name, route) => ({ path: '/site/src/pages/' + name, name, route });
const pages = [page('index.astro', '/'), page('example-components.astro', '/example-components'), page('a-folder-with-a-long-name/post.astro', '/a-folder-with-a-long-name/post')];
const node = {
  kind: 'component',
  id: 'layout',
  name: 'BaseLayout',
  props: {
    ${LONG_NAME}: { kind: 'string', value: 'https://example.com/' + 'a'.repeat(160) },
    image: { kind: 'string', value: '/images/' + 'a-really-long-image-file-name-'.repeat(4) + '.png' },
    theme: { kind: 'string', value: 'a-very-long-theme-option-name-that-is-wide-enough-to-matter' },
    description: { kind: 'string', value: 'Find our clinics across the city, with opening hours, parking notes and directions for every location we run.' },
  },
  children: [],
};
const schema = [
  { name: '${LONG_NAME}', type: 'string' },
  { name: 'image', type: 'string', optional: true },
  { name: 'theme', type: 'string', options: ['light', 'dark', 'a-very-long-theme-option-name-that-is-wide-enough-to-matter'], optional: true },
  { name: 'noindex', type: 'boolean', optional: true },
  { name: 'description', type: 'string', optional: true },
];
const layoutProps = (
  <InstancePropFields node={node} schema={schema} isLayout projectPath="/site" filePath="/site/src/pages/example-components.astro"
    onSetProp={() => {}} onRenameProp={() => {}} onSetText={() => {}} onSetContent={() => {}} onSetInline={() => {}} />
);
const host = { unavailable: undefined, plan: async () => ({ ok: false, error: { code: 'x', message: 'x' } }), apply: async () => ({ ok: true, value: undefined }) };
const template = page('a-folder-with-a-long-name/[slug].astro', '/a-folder-with-a-long-name/[slug]');
const summary = { files: 2, links: 2, moves: [], reviews: [{ file: 'src/pages/' + 'a-long-path-'.repeat(20) + '.astro', line: 6, text: '<a href="/example-components">' + 'x'.repeat(200) + '</a>' }] };
const all = { rename: true, create: true, remove: true };
const many = Array.from({ length: 60 }, (_each, index) => ({ name: 'setting' + index, type: 'string', optional: true }));
const manyProps = (
  <InstancePropFields node={{ ...node, props: {} }} schema={many} isLayout projectPath="/site" filePath="/site/src/pages/example-components.astro"
    onSetProp={() => {}} onRenameProp={() => {}} onSetText={() => {}} onSetContent={() => {}} onSetInline={() => {}} />
);
const STATES = {
  page: { page: pages[1], allowed: all, layoutProps },
  template: { page: template, allowed: all, layoutProps },
  many: { page: pages[1], allowed: all, layoutProps: manyProps },
  remove: { page: pages[1], allowed: all, layoutProps, host: { ...host, plan: async () => ({ ok: true, value: summary }) } },
  role: { page: pages[1], allowed: { rename: false, create: false, remove: false }, layoutProps },
};
const root = createRoot(document.getElementById('root'));
window.showState = (name) => root.render(
  <PageSettingsDialog key={name} pages={[...pages, template]} folders={['a-folder-with-a-long-name']} host={host} {...STATES[name]} close={() => {}} />,
);
window.showState('page');
`;

const HOST =
  '<!doctype html><html><head><meta charset="utf-8"><link rel="stylesheet" href="harness.css">' +
  '<style>html,body{margin:0;background:#111}</style></head><body><div id="root"></div>' +
  '<script>window.avb=new Proxy({},{get:(_target,name)=>String(name).startsWith("on")?()=>()=>{}:async()=>({ok:false,error:{code:"x",message:"x"}})});</script><script src="harness.js"></script></body></html>';

const PROBE = (directory) => `
const { app, BrowserWindow } = require('electron');
const { capturePageRetrying } = require(${JSON.stringify(repoPath('test/helpers/capturePage.js'))});
const fs = require('fs');
const path = require('path');
const DIRECTORY = ${JSON.stringify(directory)};
const WIDTHS = ${JSON.stringify(WIDTHS_PX)};
const MEASURE = \`new Promise((resolve) => {
  let frames = 0;
  let last = '';
  const measure = () => {
    frames += 1;
    const body = document.querySelector('.page-settings-body');
    const shape = body === null ? '' : body.scrollWidth + 'x' + body.scrollHeight + ':' + body.clientWidth;
    if (body !== null && shape === last && document.fonts.status === 'loaded') {
      const limit = body.getBoundingClientRect().right;
      const wide = [...body.querySelectorAll('*')]
        .filter((element) => element.getBoundingClientRect().right > limit + 0.5)
        .slice(0, 10)
        .map((element) => element.tagName.toLowerCase() + '.' + String(element.className).split(' ').join('.'));
      const box = (element) => element.getBoundingClientRect();
      const sections = [...body.querySelectorAll('.page-settings-section')];
      const layout = sections.map((section) => {
        const title = section.querySelector('h3');
        const heading = title === null ? { left: box(document.querySelector('.page-settings-title')).left } : box(title);
        const fields = [...section.querySelectorAll('.props-field, .page-settings-home-row')].filter((field) => field.parentElement.closest('.props-field') === null);
        const controls = fields.flatMap((field) =>
          [...field.querySelectorAll(':scope > input, :scope > textarea, :scope > .dd-trigger, .bool-seg, .asset-field, .asset-card')].map(box),
        );
        return {
          headingLeft: heading.left,
          contentRight: box(section).right - parseFloat(getComputedStyle(section).paddingRight),
          labelLefts: fields.filter((field) => field.querySelector(':scope > label') !== null).map((field) => box(field.querySelector(':scope > label')).left),
          controlLefts: controls.map((rect) => rect.left),
          controlRights: controls.map((rect) => rect.right),
          gaps: fields.slice(1).map((field, index) => box(field).top - box(fields[index]).bottom),
          labelGaps: fields.map((field) => {
            const label = field.querySelector(':scope > label');
            const next = label?.nextElementSibling;
            return label && next ? box(next).top - box(label).bottom : undefined;
          }).filter((gap) => gap !== undefined),
        };
      });
      const fill = (element) => getComputedStyle(element).backgroundColor;
      const sectionFills = sections.map(fill);
      const card = body.querySelector('.af-card');
      const cardStyle = getComputedStyle(card);
      const heights = ['.page-settings-general .props-field > input', '.page-settings-general .dd-trigger', '.page-settings-home-action']
        .map((selector) => body.querySelector(selector))
        .map((element) => (element === null ? 0 : box(element).height));
      const homeRow = body.querySelector('.page-settings-home-row');
      const homeHelp = homeRow?.querySelector('.settings-info');
      const textarea = [...body.querySelectorAll('textarea')].find((element) => element.value.startsWith('Find our clinics'));
      const title = box(document.querySelector('.page-settings-title'));
      const address = document.querySelector('.page-settings-route');
      const route = box(address);
      const footer = document.querySelector('.page-settings-footer');
      const near = (selector) => { const element = footer.querySelector(selector); return element === null ? undefined : { left: box(element).left, right: box(element).right }; };
      resolve({
        scrollWidth: body.scrollWidth,
        clientWidth: body.clientWidth,
        gutter: getComputedStyle(body).scrollbarGutter,
        wide,
        layout,
        address: { text: address.textContent, left: route.left, shown: document.querySelector('.page-settings').textContent.split(address.textContent).length - 1 },
        footer: { border: getComputedStyle(footer).borderTopWidth, fill: getComputedStyle(footer).backgroundColor, wide: footer.scrollWidth > footer.clientWidth, remove: near('.page-settings-delete'), close: near('.page-settings-close') },
        sectionGap: sections.length < 2 ? undefined : box(sections[1]).top - box(sections[0]).bottom,
        headerGap: route.top - title.bottom,
        homeLabel: [...body.querySelectorAll('.props-field > label')].map((label) => label.textContent),
        sectionFills,
        card: { border: cardStyle.borderTopWidth + ' ' + cardStyle.borderTopStyle, background: cardStyle.backgroundColor },
        heights,
        home: homeRow === null || homeHelp === undefined || homeHelp === null ? undefined : {
          rowRight: box(homeRow).right,
          helpRight: box(homeHelp).right,
          actionTop: box(homeRow.querySelector('.page-settings-home-action')).top,
          helpTop: box(homeHelp).top,
          actionHeight: box(homeRow.querySelector('.page-settings-home-action')).height,
          helpHeight: box(homeHelp).height,
        },
        textarea: textarea === undefined ? undefined : { scrollHeight: textarea.scrollHeight, clientHeight: textarea.clientHeight },
      });
      return;
    }
    last = shape;
    if (frames > 600) {
      resolve({ error: 'the dialog did not settle' });
      return;
    }
    requestAnimationFrame(step);
  };
  // A measuring error answers at once instead of leaving the probe waiting for a frame that never resolves.
  const step = () => {
    try {
      measure();
    } catch (error) {
      resolve({ error: String((error && error.stack) || error) });
    }
  };
  requestAnimationFrame(step);
})\`;
app.on('window-all-closed', () => {});
app.whenReady().then(async () => {
  const results = [];
  const win = new BrowserWindow({ show: false, width: WIDTHS[0], height: 900, webPreferences: { backgroundThrottling: false } });
  try {
    await win.loadFile(path.join(DIRECTORY, 'host.html'));
    for (const width of WIDTHS) {
      win.setContentSize(width, 900);
      const measured = await win.webContents.executeJavaScript(MEASURE);
      fs.writeFileSync(path.join(DIRECTORY, 'width-' + width + '.png'), (await capturePageRetrying(win.webContents)).toPNG());
      results.push({ width, ...measured });
    }
    // The states whose layout differs, each in one window; a state is read once it has faded in and holds still.
    const states = {};
    const readState = async (name, size, ready, read) => {
      win.setContentSize(size.width, size.height);
      await win.webContents.executeJavaScript('window.showState(' + JSON.stringify(name) + ')');
      states[name] = await win.webContents.executeJavaScript(\`new Promise((resolve) => {
        let frames = 0;
        let last = '';
        const step = () => {
          frames += 1;
          const dialog = document.querySelector('.page-settings');
          const box = (element) => { const rect = element.getBoundingClientRect(); return { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom, height: rect.height }; };
          const drawn = dialog !== null && window.innerWidth === \${size.width} && window.innerHeight === \${size.height} && (\${ready});
          const shape = drawn ? JSON.stringify(box(dialog)) : '';
          let opaque = drawn;
          for (let element = dialog; element !== null; element = element.parentElement) { opaque = opaque && getComputedStyle(element).opacity === '1'; }
          const still = opaque && document.getAnimations().every((each) => each.playState !== 'running');
          if (drawn && still && shape === last) { resolve(\${read}); return; }
          last = shape;
          if (frames > 600) { resolve({ error: 'did not settle' }); return; }
          requestAnimationFrame(step);
        };
        requestAnimationFrame(step);
      })\`);
      fs.writeFileSync(path.join(DIRECTORY, 'state-' + name + '.png'), (await capturePageRetrying(win.webContents)).toPNG());
    };
    await readState('template', { width: 900, height: 900 }, "dialog.querySelector('input[readonly]') !== null",
      "({ url: box(dialog.querySelector('input[readonly]')), folder: box(dialog.querySelector('.page-settings-folder')) })");
    await readState('many', { width: 900, height: 420 }, "dialog.querySelectorAll('.page-settings-layout .props-field').length === 60",
      "(() => { const body = dialog.querySelector('.page-settings-body'); body.scrollTop = body.scrollHeight; const last = [...dialog.querySelectorAll('.page-settings-layout .props-field')].at(-1); return { scrolls: body.scrollHeight > body.clientHeight, title: box(dialog.querySelector('.page-settings-title')), footer: box(dialog.querySelector('.page-settings-footer')), last: box(last), dialog: box(dialog), window: window.innerHeight }; })()");
    await readState('remove', { width: 520, height: 700 }, "(dialog.querySelector('.page-settings-delete')?.click(), dialog.querySelector('.page-settings-review') !== null)",
      "(() => { const press = dialog.querySelector('.page-settings-footer .danger'); const style = getComputedStyle(press); const list = dialog.querySelector('.page-settings-review ul'); const place = dialog.querySelector('.page-settings-review-place'); return { color: style.color, background: style.backgroundColor, accent: getComputedStyle(document.documentElement).getPropertyValue('--accent').trim(), sideways: list.scrollWidth > list.clientWidth, lineRight: box(place.lastElementChild).right, listRight: box(list).right }; })()");
    await readState('role', { width: 520, height: 700 }, "true", "({ buttons: [...dialog.querySelectorAll('.page-settings-footer button')].map((each) => each.textContent) })");
    console.log('RESULT ' + JSON.stringify({ results, states }));
  } catch (error) {
    console.log('RESULT ' + JSON.stringify({ error: String(error && error.stack || error) }));
  }
  app.exit(0);
});
`;

// Every heading, label and control starts at one x; controls end at the card's inner edge; groups are one gap apart
// in both cards (the props-field rhythm), the address is plain text on the field's edge, and the header breathes.
function alignment(result) {
  const failures = [];
  const near = (left, right) => Math.abs(left - right) <= 1;
  const [general, layout] = result.layout;
  const origin = general.headingLeft;
  for (const [name, section] of [
    ['General', general],
    ['Layout props', layout],
  ]) {
    if (!near(section.headingLeft, origin)) {
      failures.push(`${result.width}px: ${name} heading starts at ${section.headingLeft}, not ${origin}`);
    }
    for (const left of [...section.labelLefts, ...section.controlLefts]) {
      if (!near(left, origin)) {
        failures.push(`${result.width}px: ${name} has a label or control at x=${left}, not ${origin}`);
      }
    }
    for (const right of section.controlRights) {
      if (!near(right, section.contentRight)) {
        failures.push(`${result.width}px: ${name} has a control ending at ${right}, not the card's inner edge ${section.contentRight}`);
      }
    }
  }
  const gaps = [...general.gaps, ...layout.gaps];
  if (!(result.sectionGap > gaps[0] * 1.5)) {
    failures.push(`${result.width}px: sections (${result.sectionGap}px) stand no further apart than fields (${gaps[0]}px)`);
  }
  if (gaps.length < 4 || gaps.some((gap) => !near(gap, gaps[0]))) {
    failures.push(`${result.width}px: field groups are not one gap apart: ${gaps.map(Math.round).join(', ')}`);
  }
  const labelGaps = [...general.labelGaps, ...layout.labelGaps];
  if (labelGaps.some((gap) => !near(gap, labelGaps[0]))) {
    failures.push(`${result.width}px: label-to-field gaps differ: ${labelGaps.map(Math.round).join(', ')}`);
  }
  if (result.address.text !== '/example-components' || result.address.shown !== 1 || !near(result.address.left, origin)) {
    failures.push(`${result.width}px: the address does not stand once, on the fields' edge (${JSON.stringify(result.address)})`);
  }
  const { footer } = result;
  if (footer.border !== '0px' || footer.fill === 'rgba(0, 0, 0, 0)' || footer.wide) {
    failures.push(`${result.width}px: the footer draws a line, has no fill or is cut (${JSON.stringify(footer)})`);
  }
  if (!near(footer.close.right, general.contentRight)) {
    failures.push(`${result.width}px: Close ends at ${footer.close.right}, not where the fields end (${general.contentRight})`);
  }
  if (footer.close.left - footer.remove.right < 16) {
    failures.push(`${result.width}px: Delete stands beside Close (${JSON.stringify(footer)})`);
  }
  if (result.headerGap < 3.5) {
    failures.push(`${result.width}px: the title and the route are ${result.headerGap}px apart, less than 4px`);
  }
  if (result.homeLabel.includes('Convert to home')) {
    failures.push(`${result.width}px: the homepage action still has a separate "Convert to home" label`);
  }
  for (const [index, background] of result.sectionFills.entries()) {
    if (background !== 'rgba(0, 0, 0, 0)') {
      failures.push(`${result.width}px: section ${index} is a filled card inside the dialog (${background})`);
    }
  }
  if (result.card.border !== '0px none' || result.card.background === 'rgba(0, 0, 0, 0)') {
    failures.push(`${result.width}px: the image card draws a border or no fill (${JSON.stringify(result.card)})`);
  }
  if (result.heights.some((height) => Math.abs(height - result.heights[0]) > 0.5)) {
    failures.push(`${result.width}px: URL name, Folder and the homepage action differ in height: ${result.heights.join(', ')}`);
  }
  if (result.home === undefined) {
    failures.push(`${result.width}px: the homepage action is not one row with its '?' tip`);
  } else {
    const actionCentre = result.home.actionTop + result.home.actionHeight / 2;
    const helpCentre = result.home.helpTop + result.home.helpHeight / 2;
    if (Math.abs(actionCentre - helpCentre) > 0.5) {
      failures.push(`${result.width}px: the homepage '?' is not centred on its button (${actionCentre} vs ${helpCentre})`);
    }
    if (!near(result.home.rowRight, result.layout[0].contentRight) || result.home.helpRight > result.home.rowRight) {
      failures.push(`${result.width}px: the homepage row ends at ${result.home.rowRight}, not the section edge ${result.layout[0].contentRight}`);
    }
  }
  if (result.textarea === undefined || result.textarea.scrollHeight > result.textarea.clientHeight) {
    failures.push(`${result.width}px: the description textarea cuts its text (${JSON.stringify(result.textarea)})`);
  }
  return failures;
}

// The states read in a window of their own.
function stateFailures(states) {
  const failures = [];
  const expect = (condition, message, detail) => {
    if (!condition) {
      failures.push(`${message}: ${JSON.stringify(detail)}`);
    }
  };
  const near = (left, right) => Math.abs(left - right) <= 1;
  for (const [name, state] of Object.entries(states)) {
    if (state.error !== undefined) {
      return [`${name}: ${state.error}`];
    }
  }
  const { template, many, remove, role } = states;
  expect(near(template.url.left, template.folder.left), 'a template: the URL name starts where Folder does', template);
  expect(near(template.url.right, template.folder.right), 'a template: the URL name is as wide as Folder', template);
  expect(many.scrolls, 'many props: the body scrolls', many);
  expect(many.dialog.top >= 0, 'many props: the dialog starts inside a short window', many);
  expect(many.dialog.bottom <= many.window, 'many props: the dialog ends inside a short window', many);
  expect(many.title.top >= many.dialog.top, 'many props: the title stays at the top', many);
  expect(many.footer.bottom <= many.dialog.bottom + 1, 'many props: the footer stays in the dialog', many);
  expect(many.last.bottom <= many.footer.top, 'many props: the last prop scrolls clear of the footer', many);
  expect(remove.color === 'rgb(255, 255, 255)', 'deleting: the button’s words are white', remove);
  expect(remove.background.startsWith('rgb(') && remove.background !== remove.color, 'deleting: on a solid fill', remove);
  const [red, , blue] = remove.background.match(/\d+/g).map(Number);
  expect(red > blue, 'deleting: the fill is the danger red, not the accent', remove);
  expect(!remove.sideways, 'deleting: the list of lines never scrolls sideways', remove);
  expect(remove.lineRight < remove.listRight, 'deleting: a long path keeps its line number in view', remove);
  expect(JSON.stringify(role.buttons) === '["Close"]', 'a role that may change nothing: only Close is offered', role);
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
    console.log('page-settings-width: skipped  [needs the Electron binary]');
    return;
  }
  const directory = repoPath('node_modules/.stacki-test/page-settings-width');
  fs.rmSync(directory, { recursive: true, force: true });
  fs.mkdirSync(directory, { recursive: true });
  buildSync({
    stdin: { contents: HARNESS, resolveDir: repoPath('.'), loader: 'tsx', sourcefile: 'harness.tsx' },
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
        if (result.error !== undefined) {
          failures.push(`${result.width}px: ${result.error}`);
          continue;
        }
        if (result.scrollWidth > result.clientWidth) {
          failures.push(`${result.width}px: the body scrolls sideways (scrollWidth ${result.scrollWidth} > clientWidth ${result.clientWidth})`);
        }
        if (result.wide.length > 0) {
          failures.push(`${result.width}px: wider than the body: ${result.wide.join(', ')}`);
        }
        if (result.gutter !== 'stable') {
          failures.push(`${result.width}px: the body keeps scrollbar-gutter: stable (it is ${result.gutter})`);
        }
        failures.push(...alignment(result));
      }
      failures.push(...stateFailures(output.states));
    }
  }
  if (failures.length > 0) {
    console.error(`page-settings-width: ${failures.length} checks failed\n  ${failures.join('\n  ')}`);
    process.exitCode = 1;
  } else {
    console.log(`page-settings-width: passed  [screenshots in ${directory}]`);
  }
})();
