// The `{}` code button (src/ui/CodeBraceButton.tsx) looks and behaves the same in every place the app draws it.
//
//   node test/renderer/ui/codeBraceButtonLook.test.js
//
// Goal: pin the Props panel's `{}` (the reference the owner chose) and hold every other place to it. The MCP header's
// `{}` had grown into a 26px filled square beside the Props panel's quiet glyph, so in each place below the button is:
//   - an 18px square (a 12px glyph and 3px of padding), the glyph centred, 4px corners, and no border: the app sets
//     things apart with backgrounds, never edges;
//   - transparent and the faint text colour at rest, the hover fill when hovered, purple on a purple wash while
//     pressed (the colour a binding is written in), 0.4 opacity when disabled, a ring on keyboard focus;
//   - named by its label and tipped (data-tooltip) by its tip, `aria-pressed` only on a switch;
// and in a header row next to a file chip (the MCP header, drawn by the real McpHeader) its middle is the row's middle.
// The window is 480px wide, under the 760px at which the Settings editors (`.seo`) grow their buttons to 44px for touch;
// the `{}` keeps the reference's size there too.
// Every place's box, fills and colours equal the reference's, so a context rule that stretches or recolours it fails.
//
// Methodology: jsdom has no layout or cascade, so this renders the real components with react-dom/server, loads them
// under the app's stylesheets (esbuild resolves each sheet's @imports) in a hidden Chromium window and reads computed
// styles and boxes. The sheets load in both orders a production bundle can emit (the base first, or the feature sheets
// first), since a feature's plain-button rule tying the `{}`'s own is exactly how a copy used to drift. Hover and focus
// are forced through the DevTools protocol, not a pointer, so nothing waits on timing; transitions are switched off so
// the computed colour is the settled one. Nothing touches a project.
const fs = require('fs');
const path = require('path');
const { buildSync } = require('esbuild');
const { ROOT, repoPath } = require('../../helpers/sources.js');
const { runElectronProbe } = require('../../helpers/electronProbe.js');

const failures = [];
let checked = 0;
const check = (what, condition, detail) => {
  checked++;
  if (!condition) {
    failures.push(`  ${what}${detail ? `\n    ${detail}` : ''}`);
  }
};

const BOX_PX = 18;
const GLYPH_PX = 12;
const CENTRE_SLACK_PX = 1;
const PRESSED_COLOUR = 'rgb(146, 116, 255)';
const PRESSED_FILL = 'rgba(146, 116, 255, 0.16)';

// Every place the button is drawn, by the id of its host. `props` is the reference the others are held to.
const PLACES = ['props', 'header', 'seo-header', 'settings-row', 'dialog-head', 'modal-footer', 'data-edit', 'site-source'];
const BASE_SHEETS = ['src/features/style/tokens.css', 'src/app/styles.css'];
const FEATURE_SHEETS = [
  'src/ui/seo/seo.css',
  'src/ui/settingsList/settingsList.css',
  'src/features/projectSettings/projectSettings.css',
  'src/features/projectSettings/mcp.css',
  'src/features/siteSettings/siteSettings.css',
  'src/features/props/dataHome/dataEditRow.css',
  'src/features/pages/pageTemplate.css',
  'src/features/pages/pageSettings.css',
  'src/features/props/loopSettings.css',
  'src/features/componentProperties/componentProperties.css',
  'src/features/props/propFieldExtras.css',
];
const ORDERS = {
  'base first': [...BASE_SHEETS, ...FEATURE_SHEETS],
  'features first': ['src/features/style/tokens.css', ...FEATURE_SHEETS, 'src/app/styles.css'],
};

function bundle(pageDirectory, name, entry) {
  const outfile = path.join(pageDirectory, `${name}.cjs`);
  buildSync({
    entryPoints: [repoPath(entry)],
    outfile,
    bundle: true,
    format: 'cjs',
    platform: 'node',
    jsx: 'automatic',
    external: ['react', 'react-dom', 'react/jsx-runtime'],
    loader: { '.css': 'empty' },
    logLevel: 'silent',
  });
  return require(outfile);
}

function stylesheet(pageDirectory, orderIndex, sheets) {
  const entry = path.join(pageDirectory, `entry-${orderIndex}.css`);
  fs.writeFileSync(entry, sheets.map((file) => `@import ${JSON.stringify(path.join(ROOT, file))};`).join('\n'));
  const outfile = path.join(pageDirectory, `app-${orderIndex}.css`);
  buildSync({
    entryPoints: [entry],
    outfile,
    bundle: true,
    loader: { '.woff2': 'empty', '.woff': 'empty', '.ttf': 'empty', '.svg': 'empty', '.png': 'empty', '.jpg': 'empty', '.gif': 'empty' },
    logLevel: 'silent',
  });
  return path.basename(outfile);
}

function markup(pageDirectory) {
  const React = require('react');
  const { renderToStaticMarkup } = require('react-dom/server');
  const { CodeBraceButton } = bundle(pageDirectory, 'button', 'src/ui/CodeBraceButton.tsx');
  const { McpHeader } = bundle(pageDirectory, 'mcp', 'src/features/projectSettings/McpHeader.tsx');
  const element = React.createElement;
  const states = (extra) =>
    ['rest', 'pressed', 'disabled'].map((state) =>
      element(CodeBraceButton, {
        key: state,
        label: 'Write an expression',
        tip: state === 'pressed' ? 'Use the control' : undefined,
        pressed: state === 'rest' ? false : state === 'pressed' ? true : undefined,
        availability: state === 'disabled' ? 'disabled' : 'enabled',
        marker: `data-state-${state}`,
        onClick() {},
        ...extra,
      }),
    );
  const html = (tree) => renderToStaticMarkup(tree);
  const places = {
    props: element('div', { className: 'props-field' }, element('label', {}, element('span', { className: 'prop-label' }, 'render'), ...states({}))),
    header: element(McpHeader, { code: false, onToggleCode() {}, onOpenFile: undefined }),
    'settings-row': element('div', { className: 'settings-row' }, element('div', { className: 'settings-row-actions' }, ...states({}))),
    'dialog-head': element('div', { className: 'config-section-head' }, element('h2', {}, 'Images'), ...states({})),
    'modal-footer': element(
      'div',
      { className: 'modal-footer' },
      ...states({ className: 'page-template-code-toggle' }),
      element('button', { type: 'button' }, 'Cancel'),
    ),
    'data-edit': element(
      'div',
      { className: 'dp-edit' },
      element('button', { type: 'button', className: 'dp-edit-main' }, 'Edit'),
      ...states({ className: 'dp-edit-code' }),
    ),
    'site-source': element(
      'div',
      { className: 'site-source' },
      element('span', { className: 'site-file' }, 'astro.config.mjs'),
      ...states({ className: 'site-source-code' }),
    ),
    // The Robots, Sitemap and Packages headers sit inside `.seo`, whose narrow-window rule grows every button to 44px.
    'seo-header': element(
      'div',
      { className: 'seo' },
      element(
        'div',
        { className: 'seo-head' },
        element('div', { className: 'seo-head-row' }, element('div', { className: 'seo-heading' }, 'robots.txt'), ...states({})),
      ),
    ),
  };
  return (
    '<div style="width:380px;padding:16px">' +
    PLACES.map((place) => `<section id="place-${place}" style="margin-bottom:16px">${html(places[place])}</section>`).join('') +
    '</div>'
  );
}

const PROBE = `const { app, BrowserWindow } = require('electron');
const path = require('path');
const PLACES = ${JSON.stringify(PLACES)};
const ORDERS = ${JSON.stringify(Object.keys(ORDERS))};
app.disableHardwareAcceleration();
app.on('window-all-closed', () => app.quit());
app.whenReady().then(async () => {
  const results = {};
  for (const [orderIndex, order] of ORDERS.entries()) {
    results[order] = await measure(path.join(__dirname, 'index-' + orderIndex + '.html'));
  }
  console.log(JSON.stringify(results));
  app.quit();
});
async function measure(page) {
  const win = new BrowserWindow({ show: false, width: 480, height: 900 });
  await win.loadFile(page);
  const cdp = win.webContents.debugger;
  if (!cdp.isAttached()) {
    cdp.attach('1.3');
  }
  await cdp.sendCommand('DOM.enable');
  await cdp.sendCommand('CSS.enable');
  const { root } = await cdp.sendCommand('DOM.getDocument', { depth: -1 });
  const node = async (selector) => (await cdp.sendCommand('DOM.querySelector', { nodeId: root.nodeId, selector })).nodeId;
  const force = async (selector, classes) => cdp.sendCommand('CSS.forcePseudoState', { nodeId: await node(selector), forcedPseudoClasses: classes });
  const read = (selector) => win.webContents.executeJavaScript(\`(() => {
    const button = document.querySelector(\${JSON.stringify(selector)});
    const style = getComputedStyle(button);
    const box = button.getBoundingClientRect();
    const glyph = button.querySelector('svg').getBoundingClientRect();
    return {
      width: box.width,
      height: box.height,
      middle: box.top + box.height / 2,
      glyphWidth: glyph.width,
      glyphHeight: glyph.height,
      glyphOffsetX: glyph.left + glyph.width / 2 - (box.left + box.width / 2),
      glyphOffsetY: glyph.top + glyph.height / 2 - (box.top + box.height / 2),
      background: style.backgroundColor,
      colour: style.color,
      opacity: style.opacity,
      radius: style.borderRadius,
      border: ['Top', 'Right', 'Bottom', 'Left'].map((side) => style['border' + side + 'Width']).join(' '),
      outline: style.outlineStyle,
      title: button.getAttribute('data-tooltip'),
      label: button.getAttribute('aria-label'),
      pressed: button.getAttribute('aria-pressed'),
      disabled: button.disabled,
    };
  })()\`);
  const token = (name) => win.webContents.executeJavaScript(
    \`(() => { const probe = document.createElement('i'); probe.style.background = 'var(\${name})'; probe.style.color = 'var(\${name})'; document.body.append(probe); const value = getComputedStyle(probe).backgroundColor; probe.remove(); return value; })()\`,
  );
  const result = { faint: await token('--text-faint'), hoverFill: await token('--bg-hover'), places: {} };
  for (const place of PLACES) {
    const host = '#place-' + place;
    const first = host + (place === 'header' ? ' [data-mcp-code-toggle]' : ' [data-state-rest]');
    const rest = await read(first);
    await force(first, ['hover']);
    const hover = await read(first);
    await force(first, ['focus', 'focus-visible']);
    const focus = await read(first);
    await force(first, []);
    const pressed = place === 'header' ? undefined : await read(host + ' [data-state-pressed]');
    const disabled = place === 'header' ? undefined : await read(host + ' [data-state-disabled]');
    const row = place === 'header' ? await win.webContents.executeJavaScript(\`(() => { const row = document.querySelector('#place-header .seo-head-row').getBoundingClientRect(); return row.top + row.height / 2; })()\`) : undefined;
    result.places[place] = { rest, hover, focus, pressed, disabled, row };
  }
  cdp.detach();
  return result;
}`;

(() => {
  const electronPath = (() => {
    try {
      return require('electron');
    } catch {
      return undefined;
    }
  })();
  if (typeof electronPath !== 'string') {
    console.log('code-brace-button-look: skipped  [needs a Chromium — see test/renderer/style/computedColor.test.js]');
    return;
  }
  const pageDirectory = repoPath('node_modules/.stacki-test/code-brace-button-look');
  fs.mkdirSync(pageDirectory, { recursive: true });
  const body = markup(pageDirectory);
  for (const [orderIndex, sheets] of Object.values(ORDERS).entries()) {
    const sheet = stylesheet(pageDirectory, orderIndex, sheets);
    fs.writeFileSync(
      path.join(pageDirectory, `index-${orderIndex}.html`),
      `<!doctype html><html data-theme="dark"><meta charset=utf-8><link rel="stylesheet" href="${sheet}">` +
        '<style>body{margin:0;background:var(--bg)}*,*::before,*::after{transition:none!important}</style>' +
        body +
        '</html>',
    );
  }
  const probe = path.join(pageDirectory, 'probe.js');
  fs.writeFileSync(probe, PROBE);
  const environment = { ...process.env };
  delete environment.ELECTRON_RUN_AS_NODE;
  const run = runElectronProbe(electronPath, [probe], { env: environment });
  const line = (run.stdout || '').split('\n').find((text) => text.trim().startsWith('{'));
  if (!line) {
    check('the browser probe ran', false, (run.stderr || run.stdout || '').slice(0, 800));
  } else {
    const results = JSON.parse(line);
    for (const order of Object.keys(ORDERS)) {
      checkOrder(order, results[order]);
    }
  }
  if (failures.length) {
    console.error(`code-brace-button-look: ${failures.length} of ${checked} failed\n${failures.join('\n')}`);
    process.exit(1);
  }
  console.log(`code-brace-button-look: ${checked} passed  [real layout]`);
})();

function checkOrder(order, { faint, hoverFill, places }) {
  const reference = places.props;
  for (const place of PLACES) {
    const { rest, hover, focus, pressed, disabled, row } = places[place];
    const name = `${order}, ${place}`;
    check(`${name}: an ${BOX_PX}px square`, rest.width === BOX_PX && rest.height === BOX_PX, `${rest.width}×${rest.height}`);
    check(`${name}: a ${GLYPH_PX}px glyph`, rest.glyphWidth === GLYPH_PX && rest.glyphHeight === GLYPH_PX, `${rest.glyphWidth}×${rest.glyphHeight}`);
    check(
      `${name}: the glyph is centred`,
      Math.abs(rest.glyphOffsetX) <= 0.5 && Math.abs(rest.glyphOffsetY) <= 0.5,
      `${rest.glyphOffsetX}, ${rest.glyphOffsetY}`,
    );
    check(`${name}: 4px corners`, rest.radius === '4px', rest.radius);
    check(`${name}: no border, only fills`, rest.border === '0px 0px 0px 0px', rest.border);
    check(`${name}: transparent at rest`, rest.background === 'rgba(0, 0, 0, 0)', rest.background);
    check(`${name}: the faint colour at rest`, rest.colour === faint, `${rest.colour} vs ${faint}`);
    check(`${name}: the hover fill when hovered`, hover.background === hoverFill, `${hover.background} vs ${hoverFill}`);
    check(
      `${name}: hover as the reference's`,
      hover.background === reference.hover.background && hover.colour === reference.hover.colour,
      JSON.stringify([hover, reference.hover]),
    );
    check(`${name}: a ring on keyboard focus`, focus.outline !== 'none', focus.outline);
    check(`${name}: named by its label`, rest.label === (place === 'header' ? 'Show code' : 'Write an expression'), rest.label);
    check(`${name}: titled by its tip`, rest.title === rest.label, String(rest.title));
    check(`${name}: a switch says whether it is pressed`, rest.pressed === 'false', String(rest.pressed));
    if (place === 'header') {
      check(`${name}: centred on the chip's row`, Math.abs(rest.middle - row) <= CENTRE_SLACK_PX, `${rest.middle} vs ${row}`);
      continue;
    }
    check(
      `${name}: purple while pressed`,
      pressed.colour === PRESSED_COLOUR && pressed.background === PRESSED_FILL,
      `${pressed.colour} on ${pressed.background}`,
    );
    check(`${name}: a pressed tip says what a press does next`, pressed.title === 'Use the control' && pressed.pressed === 'true', JSON.stringify(pressed));
    check(`${name}: disabled is dimmed`, disabled.disabled && disabled.opacity === '0.4', JSON.stringify(disabled));
    check(`${name}: a plain button has no pressed state`, disabled.pressed === null, String(disabled.pressed));
    check(
      `${name}: the same box as the reference`,
      rest.width === reference.rest.width && rest.height === reference.rest.height,
      `${rest.width}×${rest.height}`,
    );
  }
}
