// The panel holds still while a popup is open.
//
//   node test/renderer/style/popupScroll.test.js
//
// A menu or a colour picker is positioned against its anchor at the moment it
// opens, and then stays where it was put. Scroll the panel underneath and the
// field slides away while the popup doesn't, until the two are in different
// places and the popup is pointing at nothing.
//
// So the panel stops scrolling while one is open. What counts as "one" is asked
// by role — every menu, picker and modal in the panel already says what it is —
// which means a popup added later obeys the rule without being listed anywhere.
// Tooltips are excluded on purpose: they appear on hover, and a panel that
// froze because the pointer paused over a segment would be worse than the
// problem being solved.

const fs = require('fs');
const path = require('path');
const { repoPath } = require('../../helpers/sources.js');

const failures = [];
let checked = 0;
const check = (what, condition, detail) => {
  checked++;
  if (!condition) {
    failures.push(`  ${what}${detail ? `\n    ${detail}` : ''}`);
  }
};

(async () => {
  const esbuild = require('esbuild');
  const buildDirectory = repoPath('node_modules/.stacki-test');
  fs.mkdirSync(buildDirectory, { recursive: true });
  const out = path.join(buildDirectory, 'popup-scroll.bundle.js');
  await esbuild.build({
    entryPoints: [repoPath('src/features/style/usePopupOpen.ts')],
    outfile: out,
    bundle: true,
    format: 'cjs',
    platform: 'node',
    external: ['react'],
    logLevel: 'silent',
  });

  const { JSDOM } = require('jsdom');
  const dom = new JSDOM('<!doctype html><div id="root"></div>', { pretendToBeVisual: true });
  global.window = dom.window;
  global.document = dom.window.document;
  global.IS_REACT_ACT_ENVIRONMENT = true;
  global.MutationObserver = dom.window.MutationObserver;

  const React = require('react');
  const { createRoot } = require('react-dom/client');
  const { act } = React;
  const usePopupOpen = require(out).default;

  // Stands in for the panel: a host with the scroller inside it, exactly as
  // StylePanel renders them.
  const Panel = () => {
    const host = React.useRef(null);
    const open = usePopupOpen(host);
    return React.createElement(
      'div',
      { ref: host, className: `style-panel-host ${open ? 'is-locked' : ''}` },
      React.createElement('div', { className: 'embed-editor_root' }, 'panel'),
    );
  };

  const root = createRoot(dom.window.document.getElementById('root'));
  await act(async () => {
    root.render(React.createElement(Panel));
  });
  const host = () => dom.window.document.querySelector('.style-panel-host');
  const locked = () => host().className.includes('is-locked');
  // The observers are async; jsdom delivers records on a microtask.
  const settle = () =>
    act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

  const put = async (where, html) => {
    const node = dom.window.document.createElement('div');
    node.innerHTML = html;
    const element = node.firstElementChild;
    where.appendChild(element);
    await settle();
    return element;
  };

  check('nothing open, nothing locked', !locked());

  // --- portaled to <body>, which is where a picker or a modal lands ------------
  const picker = await put(dom.window.document.body, '<div role="dialog" aria-label="Color picker"></div>');
  check('a colour picker locks the panel', locked());
  picker.remove();
  await settle();
  check('and closing it lets go', !locked());

  // A modal portals a backdrop with the dialog INSIDE it, so the thing that
  // counts is not always the node that was added.
  const backdrop = await put(dom.window.document.body, '<div class="embed-editor_bg-modal-backdrop"><div role="dialog"></div></div>');
  check('a dialog nested in a backdrop counts too', locked());
  backdrop.remove();
  await settle();
  check('and unlocks with it', !locked());

  // --- rendered inline, which is where the display/direction menus land --------
  const inline = await put(dom.window.document.querySelector('.embed-editor_root'), '<div role="menu"></div>');
  check('a menu inside the panel locks it', locked());
  inline.remove();
  await settle();
  check('and closing that one unlocks', !locked());

  const list = await put(dom.window.document.body, '<div role="listbox"></div>');
  check('so does a listbox', locked());
  list.remove();
  await settle();

  // --- what must NOT lock -------------------------------------------------------
  const tip = await put(dom.window.document.body, '<div role="tooltip">Grid lays out…</div>');
  check('a hover tooltip does not lock anything', !locked());
  tip.remove();
  await settle();

  const group = await put(dom.window.document.querySelector('.embed-editor_root'), '<div role="group"><button role="radio">Block</button></div>');
  check('nor does an ordinary control', !locked());
  group.remove();
  await settle();

  // A standing window (a popover no press outside closes: the component canvas's Frame settings, the code window) sits
  // beside the panel for as long as it is open. Counted, a component canvas locked the panel from open to close.
  const frameSettings = await put(
    dom.window.document.body,
    '<div role="dialog" data-popup="popover" data-popup-standing="" aria-label="Frame settings"></div>',
  );
  check('a standing window (Frame settings) does not lock the panel', !locked());
  const overWindow = await put(dom.window.document.body, '<div role="menu"></div>');
  check('a menu opened while it stands still locks', locked());
  overWindow.remove();
  await settle();
  check('and closing the menu unlocks though the window stands', !locked());
  frameSettings.remove();
  await settle();

  // --- two at once --------------------------------------------------------------
  const first = await put(dom.window.document.body, '<div role="menu"></div>');
  const second = await put(dom.window.document.body, '<div role="dialog"></div>');
  check('two popups still lock', locked());
  first.remove();
  await settle();
  check('and closing one of them does not unlock while the other is up', locked());
  second.remove();
  await settle();
  check('only the last one to close unlocks', !locked());

  await act(async () => {
    root.unmount();
  });

  // --- the rule that does the work ---------------------------------------------
  const css = fs.readFileSync(repoPath('src/app/styles.css'), 'utf8');
  check('the locked panel stops scrolling', /\.style-panel-host\.is-locked > \* \{\s*overflow-y: hidden;\s*\}/.test(css));
  check('and its gutter is reserved, so losing the bar costs no layout', /scrollbar-gutter:\s*stable/.test(css));
  const panel = fs.readFileSync(repoPath('src/features/style/StylePanel.tsx'), 'utf8');
  check('the panel asks', /usePopupOpen\(hostRef\)/.test(panel));
  check('and wears the answer', /popupOpen \? 'is-locked' : ''/.test(panel));
  const popup = fs.readFileSync(repoPath('src/ui/Popup.tsx'), 'utf8');
  check('a popover no outside press closes is marked standing', /standingAttribute\(\{ mode, dismissible: props\.dismissible \}\)/.test(popup));

  if (failures.length) {
    console.error(`\npopup-scroll: ${failures.length} failed, ${checked - failures.length} passed\n`);
    console.error(failures.join('\n') + '\n');
    process.exit(1);
  }
  console.log(`popup-scroll: ${checked} passed  [style panel, locked under a popup]`);
  process.exit(0);
})();
