// Goal: a menu of described rows (the shared Dropdown's `stacked` layout: robots.txt Presets, Page settings >
// Rendering, the formatter) never spills out of the panel it opens from. The bug this holds shut: the Presets menu
// grew to its longest description on one line and ran out of the right panel over the canvas.
//
//   node test/renderer/ui/stackedMenuSpan.test.js
//
// Method: `stackedMenuSpan` is the pure rule the Dropdown uses for those menus, so this bundles Dropdown.tsx for
// Node and calls it with trigger and panel spans: a trigger at a panel's left, one at its right (the menu then hangs
// from the trigger's right edge), a panel narrower than the cap, a right-to-left interface, and the invalid inputs
// its assertions reject. The drawn result is measured in robotsEditorChromium.test.js.
const fs = require('node:fs');
const path = require('node:path');
const { buildSync } = require('esbuild');
const { repoPath } = require('../../helpers/sources.js');

const failures = [];
let checked = 0;
const check = (what, condition, detail) => {
  checked++;
  if (!condition) {
    failures.push(`  ${what}${detail === undefined ? '' : `\n    ${JSON.stringify(detail)}`}`);
  }
};

const buildDirectory = repoPath('node_modules/.stacki-test');
fs.mkdirSync(buildDirectory, { recursive: true });
const bundlePath = path.join(buildDirectory, 'stacked-menu-span.bundle.js');
buildSync({
  entryPoints: [repoPath('src/ui/Dropdown.tsx')],
  outfile: bundlePath,
  bundle: true,
  format: 'cjs',
  platform: 'node',
  jsx: 'automatic',
  loader: { '.css': 'empty', '.svg': 'text' },
  external: ['react', 'react-dom', 'react/jsx-runtime'],
  logLevel: 'silent',
});
const { stackedMenuSpan } = require(bundlePath);

const EDGE_PX = 8;
const inside = (span, bound) => span.left >= bound.left + EDGE_PX - 0.001 && span.left + span.width <= bound.right - EDGE_PX + 0.001;

// A 322px right panel at the window's right, its Presets trigger (110px) at the panel's right.
{
  const panel = { left: 900, right: 1222 };
  const trigger = { left: 1091, right: 1201 };
  const span = stackedMenuSpan(trigger, panel, 240, 'ltr');
  check('at the panel right, the menu keeps its least width', span.width === 240, span);
  check('at the panel right, the menu hangs from the trigger right edge', span.left + span.width === trigger.right, span);
  check('at the panel right, the menu stays inside the panel', inside(span, panel), span);
}
// The same trigger at the panel's left hangs from its left edge.
{
  const panel = { left: 0, right: 322 };
  const trigger = { left: 12, right: 122 };
  const span = stackedMenuSpan(trigger, panel, 240, 'ltr');
  check('at the panel left, the menu hangs from the trigger left edge', span.left === EDGE_PX + 4, span);
  check('at the panel left, the menu stays inside the panel', inside(span, panel), span);
}
// A wide trigger is capped at 280, and a narrow panel caps it further, at its width less the edges.
{
  const wide = stackedMenuSpan({ left: 20, right: 520 }, { left: 0, right: 1200 }, 0, 'ltr');
  check('a wide trigger is capped at 280px', wide.width === 280, wide);
  const narrowPanel = { left: 0, right: 200 };
  const narrow = stackedMenuSpan({ left: 10, right: 100 }, narrowPanel, 240, 'ltr');
  check('a narrow panel caps the menu at its width less 16px', narrow.width === 184, narrow);
  check('a narrow panel keeps the menu inside it', inside(narrow, narrowPanel), narrow);
}
// Right to left: the menu hangs from the trigger's right edge, and from its left edge near the panel's left.
{
  const panel = { left: 0, right: 322 };
  const start = stackedMenuSpan({ left: 200, right: 310 }, panel, 240, 'rtl');
  check('right to left, the menu hangs from the trigger right edge', start.left + start.width === 310, start);
  const end = stackedMenuSpan({ left: 12, right: 122 }, panel, 240, 'rtl');
  check('right to left at the panel left, the menu hangs from the trigger left edge', end.left === 12, end);
}
// Invalid input crashes loudly, with the message pinned.
{
  let message = '';
  try {
    stackedMenuSpan({ left: 10, right: 5 }, { left: 0, right: 300 }, 0, 'ltr');
  } catch (error) {
    message = String(error);
  }
  check('a trigger with negative width is rejected', message.includes('stackedMenuSpan: the trigger has a width'), message);
  message = '';
  try {
    stackedMenuSpan({ left: 0, right: 5 }, { left: 0, right: 16 }, 0, 'ltr');
  } catch (error) {
    message = String(error);
  }
  check('a bound with no room inside its edges is rejected', message.includes('stackedMenuSpan: the bound has room inside its edges'), message);
}

if (failures.length > 0) {
  console.error(`stacked-menu-span: ${failures.length} of ${checked} checks failed\n${failures.join('\n')}`);
  process.exit(1);
}
console.log(`stacked-menu-span: ${checked} checks passed`);
