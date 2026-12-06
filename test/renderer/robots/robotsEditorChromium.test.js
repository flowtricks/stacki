// Goal: the robots.txt editor, drawn by real Chromium, as the owner asked on 2026-12-02 and redesigned on 2026-12-03.
// The panel leads with a one-line summary of what the file asks of each kind of crawler (tinted as a warning, with
// why in a tip, when search engines are shut out) and presets that set many crawlers at once. "Who can visit" is one
// calm keyboard tree with no card per row: every row (Everyone, each kind, each crawler) is the same component, one
// line high, with a chevron slot kept even when empty, its icon or 20px brand tile, its name (which ellipsizes) and
// one menu of one fixed width on one right edge; the only filled box inside a row is its own menu (or a brand tile).
// A crawler that follows the rule above shows that answer inside its menu after a link mark, with "Follows ..." in a
// tip; one with its own rule (GPTBot here) shows it plainly, and its menu's first option resets it. Up and Down move
// between rows, Right and Left open, enter and leave a group, Enter opens the row's menu, Space opens and closes a
// group. Every setting shows a "?" or a tip, or is listed as self-explanatory in robotsHelp.ts. Path rules sit in
// quiet blocks, one line each; adding them is a dialog that sends exactly the line its preview shows; a rule that
// hides every page from search engines carries a warning mark. A preview dialog shows the exact file, highlighted.
// The header names the file the editor writes and opens it in the code window. A route Stacki can rewrite is fully
// editable and reviewed first (a dry run, then Save); a route Stacki cannot rewrite is words: no menus, no chevrons.
//
//   node test/renderer/robots/robotsEditorChromium.test.js
//
// Method: under the Electron binary (only Chromium lays out and paints), a harness bundles the real RobotsEditor
// with the app's styles inside the real LocaleProvider, given a stand-in SeoHost whose replies are fixtures written
// here and which records every change it is sent. Each scene is drawn in an offscreen window (a window that is only
// hidden gets about one frame a second under Linux's Xvfb, and the probe's frame waits overran its 120 s kill on Linux
// and Windows CI, run 47518432764) with a temporary profile at 260, 322 and 380px (the left panel's usual width, the
// right panel's least and the panel the owner photographed), in a viewport emulated at the window's size whatever the
// screen, measured, and photographed into
// node_modules/.stacki-test/robots-editor-chromium/ (and STACKI_ROBOTS_SHOTS, when set): every group collapsed and
// opened, a hovered row (a real pointer move), a focused row (real key presses), a menu open, the presets, the add and
// preview dialogs, a private file and an empty one. The app draws one theme today (dark), so
// that is the theme drawn. Every wait is for a condition, bounded by frames and by the clock.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { buildSync } = require('esbuild');
const { runElectronProbe } = require('../../helpers/electronProbe.js');
const { repoPath } = require('../../helpers/sources.js');

const HEIGHT_PX = 1400;
// The left panel's usual width (where Desktop opens robots.txt), the right panel's least, and a common one.
const WIDTHS_PX = [260, 322, 380];
/** Under this panel width, a row that follows the rule above shows its link mark alone. */
const NARROW_PX = 300;
const SCENARIOS = ['route', 'plain', 'route-code', 'private', 'empty', 'long'];

const HARNESS = `
import ${JSON.stringify(repoPath('src/app/styles.css'))};
import React from 'react';
import { createRoot } from 'react-dom/client';
import { LocaleProvider } from ${JSON.stringify(repoPath('src/lib/i18n/LocaleProvider.tsx'))};
import RobotsEditor from ${JSON.stringify(repoPath('src/features/robots/RobotsEditor.tsx'))};
import { subscribeErrorToasts } from ${JSON.stringify(repoPath('src/ui/errorNotices.ts'))};
import { ConfirmHost } from ${JSON.stringify(repoPath('src/ui/ConfirmDialog.tsx'))};
import { ROBOTS_HELP } from ${JSON.stringify(repoPath('src/features/robots/robotsHelp.ts'))};

window.ROBOTS_HELP = ROBOTS_HELP;

window.toasts = [];
window.sent = [];
window.opened = [];
subscribeErrorToasts((notice) => window.toasts.push(notice.message), () => {});

const REVISION = 'a'.repeat(64);
const base = { revision: REVISION, site: 'https://vets.example', base: '/', notes: [], setups: [], pages: [], target: 'robots', sitemap: { kind: 'none' } };
const ROUTE = 'src/pages/robots.txt.ts';
const TEXT = 'User-agent: *\\nDisallow: /admin/\\n\\nUser-agent: GPTBot\\nDisallow: /\\n\\nSitemap: https://vets.example/sitemap-index.xml\\n';
const PRIVATE = 'User-agent: *\\nDisallow: /\\n';
const LONG = TEXT + '\\nUser-agent: ExtremelyLongCustomResearchCrawlerNameBot\\nDisallow: /\\n';
const ROUTE_SOURCE = 'export const GET = ({ site }) => {\\n  const lines = ["User-agent: *", "Disallow: /admin/", "", "User-agent: GPTBot", "Disallow: /"];\\n};\\n';
const SCENES = {
  route: {
    ...base,
    sources: [{ kind: 'endpoint', file: ROUTE, name: '' }],
    codeFiles: [{ file: ROUTE, writable: true }],
    view: { kind: 'file', file: ROUTE, text: TEXT, editing: 'route', line: 4 },
  },
  plain: {
    ...base,
    sources: [{ kind: 'public-file', file: 'public/robots.txt', name: '' }],
    codeFiles: [{ file: 'public/robots.txt', writable: true }],
    view: { kind: 'file', file: 'public/robots.txt', text: TEXT, editing: 'plain', line: undefined },
  },
  private: {
    ...base,
    sources: [{ kind: 'public-file', file: 'public/robots.txt', name: '' }],
    codeFiles: [{ file: 'public/robots.txt', writable: true }],
    view: { kind: 'file', file: 'public/robots.txt', text: PRIVATE, editing: 'plain', line: undefined },
  },
  empty: {
    ...base,
    // The site's own sitemap is found but the site has no address: the one-action notice shows.
    sitemap: { kind: 'found', origin: 'integration', files: ['sitemap-index.xml'], addresses: [] },
    sources: [{ kind: 'public-file', file: 'public/robots.txt', name: '' }],
    codeFiles: [{ file: 'public/robots.txt', writable: true }],
    view: { kind: 'file', file: 'public/robots.txt', text: '', editing: 'plain', line: undefined },
  },
  long: {
    ...base,
    sources: [{ kind: 'public-file', file: 'public/robots.txt', name: '' }],
    codeFiles: [{ file: 'public/robots.txt', writable: true }],
    view: { kind: 'file', file: 'public/robots.txt', text: LONG, editing: 'plain', line: undefined },
  },
  'route-code': {
    ...base,
    sources: [{ kind: 'endpoint', file: ROUTE, name: '' }],
    codeFiles: [{ file: ROUTE, writable: true }],
    view: { kind: 'generated', text: TEXT, from: 'none', readOnly: 'route-code' },
  },
};
const served = { origin: 'served', accuracy: 'exact', files: [{ path: '/robots.txt', text: TEXT }], filesSkipped: 0, madeAtMs: undefined };
const reply = { result: served, problem: undefined, lastBuild: undefined, served: true, running: true, buildable: false, routes: [], noindex: [] };

function stand(state) {
  return {
    project: '/fixture/' + Math.random(),
    write: true,
    code: true,
    record: () => {},
    read: () => Promise.resolve(state),
    change: (request) => {
      window.sent.push(request);
      if (request.dryRun) {
        return Promise.resolve({ ok: true, value: { state, undo: undefined, planned: { file: ROUTE, before: ROUTE_SOURCE, after: ROUTE_SOURCE.replace('"Disallow: /"]', '"Disallow: /", "", "User-agent: ClaudeBot", "Disallow: /"]') } } });
      }
      return Promise.resolve({ ok: true, value: { state, undo: 'step-1', planned: undefined } });
    },
    setUp: () => new Promise(() => {}),
    revert: () => new Promise(() => {}),
    readSource: () => new Promise(() => {}),
    saveSource: () => new Promise(() => {}),
    generated: () => Promise.resolve(reply),
    build: undefined,
    cancelBuild: undefined,
    preview: { key: 'on', start: undefined },
    openFile: (file) => window.opened.push(['files', file]),
    openCode: (file, line) => window.opened.push(['code', file, line]),
    openSitemapSettings: () => window.opened.push(['sitemap']),
    openWebAddress: () => window.opened.push(['site']),
    openRobotsSettings: undefined,
    watch: () => () => {},
  };
}

window.mount = (name, width) => {
  window.root?.unmount();
  window.toasts.length = 0;
  window.sent.length = 0;
  window.opened.length = 0;
  document.documentElement.lang = '';
  const host = document.getElementById('host');
  host.innerHTML = '<div id="root" class="panel left" style="width:' + width + 'px;height:${HEIGHT_PX}px;padding:12px;box-sizing:border-box;overflow:auto;scrollbar-gutter:stable"></div>';
  window.root = createRoot(document.getElementById('root'));
  window.root.render(React.createElement(LocaleProvider, { languageTags: ['en'] }, React.createElement(RobotsEditor, { host: stand(SCENES[name]) }), React.createElement(ConfirmHost)));
};

window.until = (condition, framesMax = 600) =>
  new Promise((resolve) => {
    const deadlineMs = performance.now() + 15000;
    let frames = 0;
    const frame = () => {
      let value;
      try { value = condition(); } catch { value = false; }
      if (value) { resolve(value); return; }
      frames += 1;
      if (frames > framesMax || performance.now() > deadlineMs) { resolve(false); return; }
      requestAnimationFrame(frame);
    };
    frame();
  });
`;

const STEPS = `
window.steps = (() => {
  const editor = () => document.querySelector('[data-seo-editor="robots"]');
  const rows = () => [...document.querySelectorAll('.robots-row')];
  const transparent = (color) => color === 'rgba(0, 0, 0, 0)' || color === 'transparent';
  const settled = () => window.until(() => document.getAnimations().every((animation) => animation.playState !== 'running'));
  const setOpen = async (open) => {
    for (const header of [...document.querySelectorAll('[data-robots-toggle][aria-expanded="' + String(!open) + '"]')]) { header.click(); }
    await window.until(() => document.querySelectorAll('[data-robots-toggle][aria-expanded="' + String(!open) + '"]').length === 0);
    await window.until(() => [...document.images].every((image) => image.complete));
    await settled();
  };
  return {
    async ready() {
      const drawn = await window.until(() => document.documentElement.lang === 'en' && editor() !== null && editor().getAttribute('aria-busy') === 'false' && document.querySelector('[data-robots-kind="everyone"]') !== null);
      await window.until(() => [...document.images].every((image) => image.complete));
      return Boolean(drawn);
    },
    collapse: () => setOpen(false),
    expand: () => setOpen(true),
    // Where a row is on screen, for the probe's real pointer.
    rowPoint(key) {
      const row = document.querySelector('[data-robots-row="' + key + '"]');
      if (row === null) { return undefined; }
      const box = row.querySelector('.robots-name').getBoundingClientRect();
      return { x: Math.round(box.left + 4), y: Math.round(box.top + box.height / 2) };
    },
    // Waits until the browser has the row under the pointer and its hover fill has finished any transition, so the
    // fill read next is the one a person sees, not a frame of the fade in.
    async hovered(key) {
      const row = await window.until(() => document.querySelector('[data-robots-row="' + key + '"]:hover'));
      await settled();
      return Boolean(row);
    },
    hoverFill(key) {
      const row = document.querySelector('[data-robots-row="' + key + '"]');
      return { row: getComputedStyle(row).backgroundColor, menu: getComputedStyle(row.querySelector('.dd-trigger')).backgroundColor };
    },
    focusFirstRow() {
      document.querySelector('[data-robots-row="everyone"]').focus();
      return document.activeElement?.getAttribute('data-robots-row');
    },
    focused() {
      const active = document.activeElement;
      return {
        row: active?.getAttribute('data-robots-row') ?? undefined,
        expanded: Object.fromEntries([...document.querySelectorAll('[data-robots-toggle]')].map((row) => [row.getAttribute('data-robots-toggle'), row.getAttribute('aria-expanded')])),
        menu: document.querySelector('.dd-popup') !== null,
        outline: active === null ? undefined : getComputedStyle(active).outlineStyle,
        visible: active === null ? false : active.matches(':focus-visible'),
        tabStops: rows().filter((row) => row.tabIndex === 0).length,
      };
    },
    measure() {
      const root = editor();
      const panel = document.getElementById('root');
      const all = rows();
      const heights = [...new Set(all.map((row) => Math.round(row.getBoundingClientRect().height)))];
      const cells = all.map((row) => {
        const rowBox = row.getBoundingClientRect();
        const cell = row.querySelector('.robots-cell').getBoundingClientRect();
        return { key: row.getAttribute('data-robots-row'), right: Math.round(cell.right), width: Math.round(cell.width), inside: cell.top >= rowBox.top - 0.5 && cell.bottom <= rowBox.bottom + 0.5 };
      });
      // No filled box inside a row but its own menu and a brand tile; no filled box around a row up to the panel.
      const nested = [];
      for (const row of all) {
        for (const element of row.querySelectorAll('*')) {
          if (element.closest('.dd-trigger, .brand-logo') !== null) { continue; }
          if (!transparent(getComputedStyle(element).backgroundColor)) { nested.push(row.getAttribute('data-robots-row') + ' ' + element.className); }
        }
        for (let up = row.parentElement; up !== null && up !== panel; up = up.parentElement) {
          if (!transparent(getComputedStyle(up).backgroundColor)) { nested.push(row.getAttribute('data-robots-row') + ' inside ' + up.className); }
        }
      }
      const layout = all.map((row) => [...row.children].map((child) => (child.matches('.robots-kind-icon, .brand-logo') ? 'icon' : child.classList[0])).join(' '));
      const middle = (element) => { const box = element.getBoundingClientRect(); return box.top + box.height / 2; };
      const centers = all.map((row) => Math.max(
        Math.abs(middle(row.children[1]) - middle(row.querySelector('.robots-name-text'))),
        Math.abs(middle(row.querySelector('.robots-cell')) - middle(row.querySelector('.robots-name-text'))),
      ));
      // A label kept only for screen readers (a narrow panel's link-mark-only menu) is not a value on screen.
      const values = [...root.querySelectorAll('.robots-access .dd-label, .robots-cell .robots-value-text')].filter((label) => getComputedStyle(label).clipPath === 'none').map((label) => ({
        text: label.textContent.trim(),
        cut: label.scrollWidth > label.clientWidth + 1,
      }));
      const tips = [...root.querySelectorAll('.robots-cell[data-robots-rule="inherit"]')].map((cell) => cell.querySelector('.info-hint-text')?.textContent ?? '');
      const linkMarks = [...root.querySelectorAll('.robots-access-inherit .dd-icon, .robots-cell .robots-link-mark')].filter((mark) => getComputedStyle(mark).display !== 'none').length;
      const settings = [...root.querySelectorAll('[data-robots-setting]')].map((element) => {
        const id = element.getAttribute('data-robots-setting');
        const entry = window.ROBOTS_HELP[id];
        return {
          id,
          known: entry !== undefined,
          self: entry !== undefined && entry.kind === 'self' && entry.reason.length > 0,
          help: element.querySelector('.prop-tip-icon') !== null || element.querySelector('.tip-anchor[aria-describedby]') !== null,
        };
      });
      const sections = [...root.querySelectorAll('.seo-section')].map((section) => ({
        title: section.getAttribute('aria-label'),
        help: section.querySelector('.seo-section-head .prop-tip-icon') !== null,
        helps: section.querySelectorAll('.seo-section-head .prop-tip-icon').length,
        tip: section.querySelector('.seo-section-head .prop-tip-icon')?.getAttribute('aria-label') ?? '',
      }));
      const lines = [...root.querySelectorAll('.robots-rule:not(:has(.site-path-custom)), .robots-rule-head, .robots-add-other, .robots-rule-meta')].map((line) => Math.round(line.getBoundingClientRect().height));
      const crawlers = [...root.querySelectorAll('[data-robots-crawler]')].map((row) => {
        const tile = row.querySelector('.brand-logo');
        const image = tile?.querySelector('img');
        const box = tile?.getBoundingClientRect();
        return {
          agent: row.getAttribute('data-robots-crawler'),
          logo: tile?.getAttribute('data-logo'),
          image: image === null || image === undefined ? undefined : { alt: image.getAttribute('alt'), data: image.src.startsWith('data:image/svg+xml,'), loaded: image.naturalWidth > 0 },
          icon: tile?.querySelector('svg[data-central-icon]')?.getAttribute('data-central-icon'),
          size: box === undefined ? undefined : [Math.round(box.width), Math.round(box.height)],
        };
      });
      const whoHead = [...root.querySelectorAll('.seo-section')].find((section) => section.querySelector('.robots-visitors') !== null)?.querySelector('.seo-section-head h4');
      const everyoneIcon = root.querySelector('[data-robots-row="everyone"]')?.children[1];
      const presetsMenu = root.querySelector('.robots-presets-menu');
      // The one-action notice: its button at a plain button's own height, centred, the card's padding around it.
      const noticeOf = () => {
        const card = root.querySelector('[data-robots-sitemap-no-site]');
        const button = card?.querySelector('button');
        if (card === null || card === undefined || button === null || button === undefined) { return undefined; }
        const plain = document.createElement('button');
        plain.textContent = button.textContent;
        card.parentElement.append(plain);
        const standard = plain.getBoundingClientRect().height;
        plain.remove();
        const outer = card.getBoundingClientRect();
        const inner = button.getBoundingClientRect();
        return { standard, height: inner.height, above: inner.top - outer.top, below: outer.bottom - inner.bottom };
      };
      // Pages and folders: the code line sits a clear step under its rule's controls; no tip on a control that shows its
      // value; each rule's path is the picker.
      const ruleBlocks = [...root.querySelectorAll('.robots-rule-block')].map((block) => {
        const controls = block.querySelector('.robots-rule')?.getBoundingClientRect();
        const meta = block.querySelector('.robots-rule-meta')?.getBoundingClientRect();
        return {
          gap: controls === undefined || meta === undefined ? undefined : meta.top - controls.bottom,
          kindTips: block.querySelectorAll('.tip-anchor .robots-kind, .robots-kind[data-tooltip]').length,
          picker: block.querySelector('[data-site-path-picker]')?.getAttribute('data-site-path-picker'),
        };
      });
      return {
        ruleBlocks,
        notice: noticeOf(),
        align: {
          headingLeft: whoHead?.getBoundingClientRect().left,
          everyoneIconLeft: everyoneIcon?.getBoundingClientRect().left,
          presetsRight: presetsMenu?.getBoundingClientRect().right,
          presetsWidth: presetsMenu?.getBoundingClientRect().width,
          cellRights: all.map((row) => row.querySelector('.robots-cell .dd-trigger, .robots-cell .robots-value')?.getBoundingClientRect().right),
          cellWidths: all.map((row) => row.querySelector('.robots-cell .dd-trigger, .robots-cell .robots-value')?.getBoundingClientRect().width),
        },
        file: document.querySelector('[data-file-chip]')?.getAttribute('data-file-chip'),
        summary: root.querySelector('[data-robots-summary] .robots-summary-text')?.textContent.trim(),
        summaryWarn: root.querySelector('.robots-summary-warn') !== null,
        hidesSite: root.querySelectorAll('[data-robots-hides-site]').length,
        heights,
        cells,
        nested,
        layout: [...new Set(layout)],
        centersOff: Math.max(0, ...centers),
        values,
        tips: [...new Set(tips)],
        linkMarks,
        inheritCells: root.querySelectorAll('.robots-cell[data-robots-rule="inherit"]').length,
        settings,
        sections,
        lines: [...new Set(lines)],
        names: [...root.querySelectorAll('.robots-name-text')].map((name) => ({ text: name.textContent, ellipsis: getComputedStyle(name).textOverflow === 'ellipsis', cut: name.scrollWidth > name.clientWidth + 1, need: name.scrollWidth - name.clientWidth })),
        kinds: [...root.querySelectorAll('.robots-row[data-robots-kind]')].map((row) => ({
          kind: row.getAttribute('data-robots-kind'),
          icon: row.querySelector('[data-robots-kind-icon] svg[data-central-icon]')?.getAttribute('data-central-icon'),
          infoIcons: row.querySelectorAll('.settings-info').length,
          help: row.querySelector('.prop-tip-icon') !== null,
        })),
        crawlers,
        menus: root.querySelectorAll('.robots-access, .robots-kind').length,
        chevrons: root.querySelectorAll('[data-robots-toggle] .robots-chevron svg').length,
        overrides: [...root.querySelectorAll('[data-robots-crawler]')].filter((row) => row.querySelector('.robots-cell[data-robots-rule="own"]') !== null).map((row) => row.getAttribute('data-robots-crawler')),
        inheriting: [...root.querySelectorAll('[data-robots-crawler]')].filter((row) => row.querySelector('.robots-cell[data-robots-rule="inherit"]') !== null).length,
        inheritWords: [...new Set([...root.querySelectorAll('[data-robots-crawler] .robots-access-inherit .dd-label, [data-robots-crawler] .robots-value-inherit .robots-value-text')].map((label) => label.textContent.trim()))],
        selects: root.querySelectorAll('select').length,
        sideways: panel.scrollWidth > panel.clientWidth + 1,
        toasts: [...window.toasts],
      };
    },
    async openMenu(key) {
      document.querySelector('[data-robots-row="' + key + '"] .dd-trigger').click();
      const menu = await window.until(() => document.querySelector('.dd-popup'));
      await settled();
      return { open: Boolean(menu), options: [...document.querySelectorAll('.dd-popup [role="option"]')].map((option) => option.textContent.trim()) };
    },
    async closeMenu() {
      const popup = document.querySelector('.dd-popup');
      if (popup !== null) {
        (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        await window.until(() => document.querySelector('.dd-popup') === null);
      }
      return document.querySelector('.dd-popup') === null;
    },
    async openPresets() {
      document.querySelector('.robots-presets-menu').click();
      await window.until(() => document.querySelector('.dd-popup'));
      await settled();
      const box = (element) => { const rect = element.getBoundingClientRect(); return { left: rect.left, right: rect.right, width: rect.width }; };
      const descriptions = [...document.querySelectorAll('.dd-popup .dd-description')];
      return {
        options: [...document.querySelectorAll('.dd-popup [role="option"]')].map((option) => option.textContent.trim()),
        // Its layout box, not its painted one: the open's scale-in transform would shrink the painted box by 1.5%.
        menu: (() => { const menu = document.querySelector('.dd-popup'); return { left: menu.offsetLeft, right: menu.offsetLeft + menu.offsetWidth, width: menu.offsetWidth }; })(),
        panel: box(document.getElementById('root')),
        trigger: box(document.querySelector('.robots-presets-menu')),
        descriptionLines: descriptions.map((each) => Math.round(each.getBoundingClientRect().height / parseFloat(getComputedStyle(each).lineHeight))),
        descriptionsCut: descriptions.filter((each) => each.scrollHeight > each.clientHeight + 1).length,
      };
    },
    async pickPreset(label) {
      const option = [...document.querySelectorAll('.dd-popup [role="option"]')].find((each) => each.textContent.includes(label));
      const before = window.sent.length;
      option?.click();
      await window.until(() => window.sent.length > before || document.querySelector('.modal') !== null);
      await settled();
      return { sent: window.sent.slice(before).map((each) => each.edit), dialog: document.querySelector('.modal .modal-header')?.textContent ?? undefined };
    },
    async cancelDialog() {
      const cancel = [...document.querySelectorAll('.modal button')].find((each) => each.textContent.trim() === 'Cancel');
      cancel?.click();
      await window.until(() => document.querySelector('.modal') === null);
      return document.querySelector('.modal') === null;
    },
    async toggleChecks() {
      const header = document.querySelector('[data-robots-toggle="search"]');
      const before = header.getAttribute('aria-expanded');
      header.querySelector('.dd-trigger').click();
      const menu = await window.until(() => document.querySelector('.dd-popup'));
      const afterMenu = header.getAttribute('aria-expanded');
      (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      await window.until(() => document.querySelector('.dd-popup') === null);
      header.querySelector('.robots-name-text').click();
      await window.until(() => header.getAttribute('aria-expanded') !== before);
      const afterName = header.getAttribute('aria-expanded');
      header.click();
      await window.until(() => header.getAttribute('aria-expanded') === before);
      return { before, menu: Boolean(menu), afterMenu, afterName, afterSecond: header.getAttribute('aria-expanded'), role: header.getAttribute('role'), cursor: getComputedStyle(header).cursor };
    },
    async resetGptBot() {
      const before = window.sent.length;
      document.querySelector('[data-robots-crawler="GPTBot"] .dd-trigger').click();
      const option = await window.until(() => [...document.querySelectorAll('.dd-popup [role="option"]')].find((each) => each.textContent.trim().startsWith('Reset to Everyone')));
      option?.click();
      await window.until(() => window.sent.length > before);
      return window.sent.slice(before).map((each) => each.edit);
    },
    async openAdd() {
      document.querySelector('[data-robots-add-open="0"]').click();
      const dialog = await window.until(() => document.querySelector('.robots-add-dialog [data-robots-add="0"]'));
      await settled();
      return { title: document.querySelector('.robots-add-dialog .modal-header')?.textContent, open: Boolean(dialog) };
    },
    async addStartsWith() {
      const add = document.querySelector('[data-robots-add="0"]');
      const kindBefore = add.querySelector('.robots-kind .dd-label').textContent.trim();
      add.querySelector('.robots-add-mode').click();
      const option = await window.until(() => [...document.querySelectorAll('[role="option"]')].find((each) => each.textContent.trim() === 'Starts with'));
      option?.click();
      const input = await window.until(() => add.querySelector('.robots-pattern-input'));
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
      setter.call(input, '/services');
      input.dispatchEvent(new Event('input', { bubbles: true }));
      const preview = await window.until(() => add.querySelector('[data-robots-add-preview] .robots-rule-code')?.textContent);
      await settled();
      return { kindBefore, preview };
    },
    async submitAdd() {
      const before = window.sent.length;
      document.querySelector('[data-robots-add="0"] .robots-add-button').click();
      await window.until(() => window.sent.length > before);
      await window.until(() => document.querySelector('.robots-add-dialog') === null);
      return { sent: window.sent.slice(before).map((each) => each.edit), closed: document.querySelector('.robots-add-dialog') === null };
    },
    async openPreview() {
      document.querySelector('[data-robots-preview-open]').click();
      const body = await window.until(() => document.querySelector('[data-robots-preview] .code-block'));
      await settled();
      return { text: body ? body.textContent : undefined, highlighted: document.querySelectorAll('[data-robots-preview] .code-block span[class]').length > 0 };
    },
    async closePreview() {
      [...document.querySelectorAll('.robots-preview-dialog button')].find((each) => each.textContent.trim() === 'Done')?.click();
      await window.until(() => document.querySelector('.robots-preview-dialog') === null);
      return document.querySelector('.robots-preview-dialog') === null;
    },
    openFile() {
      document.querySelector('[data-file-chip-open]')?.click();
      document.querySelector('[data-robots-sitemap-open]')?.click();
      return [...window.opened];
    },
    async blockAiTraining() {
      const trigger = document.querySelector('[data-robots-kind="ai-training"] .robots-access');
      trigger.click();
      const option = await window.until(() => [...document.querySelectorAll('[role="option"]')].find((each) => each.textContent.trim() === 'Blocked'));
      if (!option) { return { error: 'no Blocked option' }; }
      option.click();
      const dialog = await window.until(() => document.querySelector('[data-robots-review]'));
      if (!dialog) { return { error: 'no review', sent: window.sent.map((each) => each.dryRun) }; }
      await settled();
      const title = document.querySelector('.robots-review-dialog .modal-header')?.textContent;
      const sentBefore = window.sent.map((each) => ({ dryRun: each.dryRun, op: each.edit.op }));
      return { title, sentBefore };
    },
    async save() {
      [...document.querySelectorAll('.robots-review-dialog button')].find((each) => each.textContent.trim() === 'Save')?.click();
      await window.until(() => document.querySelector('[data-robots-review]') === null);
      return { open: document.querySelector('[data-robots-review]') !== null, sent: window.sent.map((each) => ({ dryRun: each.dryRun, op: each.edit.op })) };
    },
  };
})();
`;

const HOST =
  '<!doctype html><html><head><meta charset="utf-8"><link rel="stylesheet" href="/harness.css"><style>html,body{margin:0;background:#111}' +
  '#host{position:relative}</style></head>' +
  '<body><div id="host"></div><script src="/harness.js"></script><script src="/steps.js"></script></body></html>';

const PROBE = (directory, profile, shots) => `
const { app, BrowserWindow } = require('electron');
const { capturePageRetrying } = require(${JSON.stringify(repoPath('test/helpers/capturePage.js'))});
const fs = require('fs');
const http = require('http');
const path = require('path');
const DIRECTORY = ${JSON.stringify(directory)};
const SHOTS = ${JSON.stringify(shots)};
const TYPES = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.woff2': 'font/woff2', '.svg': 'image/svg+xml' };
// A probe never reads the person's keychain, and keeps its profile in a temporary folder of its own.
app.commandLine.appendSwitch('use-mock-keychain');
app.setPath('userData', ${JSON.stringify(profile)});
app.on('window-all-closed', () => {});
app.whenReady().then(async () => {
  const server = http.createServer((request, response) => {
    const name = request.url.split('?')[0] === '/' ? 'host.html' : request.url.split('?')[0].slice(1);
    const file = path.join(DIRECTORY, name);
    if (!file.startsWith(DIRECTORY) || !fs.existsSync(file)) { response.writeHead(404); response.end(); return; }
    response.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' });
    response.end(fs.readFileSync(file));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const win = new BrowserWindow({ show: false, width: 1200, height: ${HEIGHT_PX}, useContentSize: true, webPreferences: { contextIsolation: false, backgroundThrottling: false, offscreen: true } });
  const host = (code) => win.webContents.executeJavaScript(code);
  const output = { cases: [], viewport: undefined, error: undefined };
  const shoot = async (name, width, height = ${HEIGHT_PX}) => {
    const image = await capturePageRetrying(win.webContents, { x: 0, y: 0, width, height });
    fs.writeFileSync(path.join(DIRECTORY, name + '.png'), image.toPNG());
    if (SHOTS !== undefined) { fs.writeFileSync(path.join(SHOTS, name + '.png'), image.toPNG()); }
  };
  const frames = () => host('new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))');
  // Real input, so :hover and :focus-visible are the browser's own.
  const pointAt = (point) => win.webContents.sendInputEvent({ type: 'mouseMove', x: point.x, y: point.y });
  const press = async (keyCode) => {
    win.webContents.sendInputEvent({ type: 'keyDown', keyCode });
    if (keyCode === 'Space') { win.webContents.sendInputEvent({ type: 'char', keyCode: ' ' }); }
    win.webContents.sendInputEvent({ type: 'keyUp', keyCode });
    await frames();
    await frames();
  };
  try {
    await win.loadURL('http://127.0.0.1:' + server.address().port + '/');
    // The OS clamps a window to its screen, offscreen or not: Windows CI's 1024x768 screen leaves about 681 px of
    // page, and the hovered row sits near y 750 in a ${HEIGHT_PX} px page, so the pointer moved outside the page and
    // no row ever took :hover (run 47647715230). The viewport is emulated at the window's size once the page is loaded
    // (sent before the first load, the command never answers), and the result carries the size the page read.
    win.webContents.debugger.attach('1.3');
    await win.webContents.debugger.sendCommand('Emulation.setDeviceMetricsOverride', { width: 1200, height: ${HEIGHT_PX}, deviceScaleFactor: 0, mobile: false });
    output.viewport = await host('({ width: innerWidth, height: innerHeight })');
    for (const name of ${JSON.stringify(SCENARIOS)}) {
      for (const width of ${JSON.stringify(WIDTHS_PX)}) {
        await host('window.mount(' + JSON.stringify(name) + ', ' + width + ')');
        const drawn = await host('window.steps.ready()');
        const stem = name + '-' + width;
        const extra = {};
        if (name !== 'route-code') {
          await host('window.steps.collapse()');
          extra.collapsed = await host('window.steps.measure()');
          await shoot(stem + '-collapsed', width, 1000);
        }
        await host('window.steps.expand()');
        const measured = drawn ? await host('window.steps.measure()') : undefined;
        await shoot(stem + '-expanded', width);
        if (name === 'plain' || name === 'long') {
          const point = await host('window.steps.rowPoint("crawler:Claude-User")');
          if (point !== undefined) {
            pointAt(point);
            extra.hovered = await host('window.steps.hovered("crawler:Claude-User")');
            extra.hover = await host('window.steps.hoverFill("crawler:Claude-User")');
            await shoot(stem + '-hover', width);
            pointAt({ x: width + 200, y: 5 });
            await frames();
          }
          await host('window.steps.collapse()');
          // Keys reach the page only once it has focus, and :focus-visible holds only in a focused document. An
          // offscreen window takes focus from focusOnWebView; webContents.focus() leaves document.hasFocus() false.
          win.focusOnWebView();
          if (!(await host('window.until(() => document.hasFocus())'))) {
            throw new Error('the page never took focus');
          }
          await host('window.steps.focusFirstRow()');
          await press('Down');
          extra.keyDown = await host('window.steps.focused()');
          await press('Right');
          extra.keyExpand = await host('window.steps.focused()');
          await press('Right');
          extra.keyInto = await host('window.steps.focused()');
          await shoot(stem + '-focus', width, 1000);
          await press('Left');
          extra.keyOut = await host('window.steps.focused()');
          await press('Left');
          extra.keyCollapse = await host('window.steps.focused()');
          await press('Space');
          extra.keySpace = await host('window.steps.focused()');
          await press('Space');
          await press('Return');
          extra.keyEnter = await host('window.steps.focused()');
          await shoot(stem + '-menu-keyboard', 760, 1000);
          await host('window.steps.closeMenu()');
        }
        if (name === 'plain') {
          await host('window.steps.expand()');
          extra.menu = await host('window.steps.openMenu("crawler:GPTBot")');
          await shoot(stem + '-menu-override', 760);
          await host('window.steps.closeMenu()');
          extra.menuInherit = await host('window.steps.openMenu("crawler:Claude-User")');
          await shoot(stem + '-menu-linked', 760);
          await host('window.steps.closeMenu()');
          extra.presets = await host('window.steps.openPresets()');
          await shoot(stem + '-presets', 760, 700);
          extra.privatePreset = await host('window.steps.pickPreset("Private")');
          await shoot(stem + '-preset-confirm', 1200, 1000);
          await host('window.steps.cancelDialog()');
          extra.addDialog = await host('window.steps.openAdd()');
          extra.added = await host('window.steps.addStartsWith()');
          await shoot(stem + '-add-dialog', 1200, 1000);
          extra.submitted = await host('window.steps.submitAdd()');
          extra.preview = await host('window.steps.openPreview()');
          await shoot(stem + '-preview', 1200, 1000);
          await host('window.steps.closePreview()');
        }
        if (name === 'plain' && width === 380) {
          extra.toggled = await host('window.steps.toggleChecks()');
          extra.reset = await host('window.steps.resetGptBot()');
          extra.opened = await host('window.steps.openFile()');
        }
        if (name === 'route' && width === 380) {
          extra.opened = await host('window.steps.openFile()');
          extra.review = await host('window.steps.blockAiTraining()');
          await shoot(stem + '-review', 1200);
          extra.saved = await host('window.steps.save()');
        }
        output.cases.push({ name, width, drawn, measured, ...extra });
      }
    }
  } catch (error) { output.error = String((error && error.stack) || error); }
  // The result goes to a file, not stdout: past 64 KB a pipe still holds part of the line when the app quits, and the
  // test read a cut-off JSON line (gate run of 2026-12-04).
  fs.writeFileSync(path.join(DIRECTORY, 'result.json'), JSON.stringify(output));
  console.log('RESULT result.json');
  win.destroy(); server.close(); app.quit();
});
`;

const LISTED_MARKS = {
  Googlebot: 'google',
  Bingbot: 'bing',
  GPTBot: 'openai',
  'OAI-SearchBot': 'openai',
  'ChatGPT-User': 'openai',
  DuckDuckBot: 'duckduckgo',
  Applebot: 'apple',
  ClaudeBot: 'anthropic',
  'Google-Extended': 'googlegemini',
  'Applebot-Extended': 'apple',
  'meta-externalagent': 'meta',
  Bytespider: 'bytedance',
  'Claude-SearchBot': 'claude',
  'Claude-User': 'claude',
  PerplexityBot: 'perplexity',
  'Perplexity-User': 'perplexity',
};
const LISTED_ICONS = { CCBot: 'globe' };

// The checks every drawn list holds, collapsed or open: one row height, one menu width on one right edge, every menu
// on its row's line, one layout of slots, nothing filled but menus and brand tiles, icons and names on one centre
// line, nothing running sideways, names that ellipsize, every setting explained.
function checkList(expect, label, measured, narrow) {
  expect(`${label}: every row is one height`, measured.heights.length === 1, measured.heights);
  const rights = [...new Set(measured.cells.map((cell) => cell.right))];
  const widths = [...new Set(measured.cells.map((cell) => cell.width))];
  expect(`${label}: every menu ends on one right edge`, rights.length === 1, rights);
  // In the narrow left panel a following row's menu is its link mark alone, so only the right edge is shared there.
  if (!narrow) {
    expect(`${label}: every menu is one width`, widths.length === 1, widths);
  }
  expect(
    `${label}: every menu sits on its row's line, never wrapped below it`,
    measured.cells.every((cell) => cell.inside),
    measured.cells.filter((cell) => !cell.inside),
  );
  expect(`${label}: every row is the same slots in the same order`, measured.layout.length === 1, measured.layout);
  expect(`${label}: no filled box inside or around a row but its menu and brand tile`, measured.nested.length === 0, measured.nested);
  expect(`${label}: icon, name and menu share one centre line`, measured.centersOff <= 1, measured.centersOff);
  expect(`${label}: nothing runs sideways`, !measured.sideways);
  expect(
    `${label}: names ellipsize`,
    measured.names.every((name) => name.ellipsis),
    measured.names,
  );
  expect(`${label}: no native select`, measured.selects === 0);
  expect(`${label}: no toast`, measured.toasts.length === 0, measured.toasts);
  expect(
    `${label}: every setting shows its help or is listed as self-explanatory`,
    measured.settings.length > 0 && measured.settings.every((setting) => setting.known && (setting.help || setting.self)),
    measured.settings.filter((setting) => !setting.known || !(setting.help || setting.self)),
  );
  expect(
    `${label}: every section head shows one "?", never two side by side`,
    measured.sections.every((section) => section.helps === 1),
    measured.sections.map((section) => [section.title, section.helps]),
  );
  expect(`${label}: every section title carries a "?"`, measured.sections.length >= 3 && measured.sections.every((section) => section.help), measured.sections);
  expect(
    `${label}: every rule line, head and add field is one line`,
    measured.lines.every((height) => height <= 34),
    measured.lines,
  );
}

function check(output) {
  const failures = [];
  const expect = (name, condition, detail) => {
    if (!condition) {
      failures.push(detail === undefined ? name : `${name} (${JSON.stringify(detail)})`);
    }
  };
  expect(
    'every scene was drawn',
    output.cases.length === SCENARIOS.length * WIDTHS_PX.length && output.cases.every((each) => each.drawn === true),
    output.cases.length,
  );
  expect(
    `the page is the window's 1200x${HEIGHT_PX}, whatever the screen`,
    output.viewport?.width === 1200 && output.viewport.height === HEIGHT_PX,
    output.viewport,
  );
  for (const each of output.cases) {
    const { name, width, measured } = each;
    if (measured === undefined) {
      continue;
    }
    const label = `${name} at ${width}px`;
    const narrow = width < NARROW_PX;
    checkList(expect, `${label}, open`, measured, narrow);
    if (each.collapsed !== undefined) {
      checkList(expect, `${label}, collapsed`, each.collapsed, narrow);
    }
    {
      expect(
        `${label}: no value is cut short`,
        measured.values.length >= (narrow ? 1 : 4) && measured.values.every((value) => !value.cut),
        measured.values.filter((value) => value.cut),
      );
    }
    expect(
      `${label}: each group leads with its Central icon and carries a "?", never an (i)`,
      JSON.stringify(Object.fromEntries(measured.kinds.map((kind) => [kind.kind, kind.icon]))) ===
        JSON.stringify({ everyone: 'globe', search: 'search', 'ai-training': 'brain', 'ai-search': 'searchIntelligence' }) &&
        measured.kinds.every((kind) => kind.infoIcons === 0 && kind.help),
      measured.kinds,
    );
    if (name !== 'route-code' && name !== 'empty') {
      expect(`${label}: the header names the file`, measured.file === (name === 'route' ? 'src/pages/robots.txt.ts' : 'public/robots.txt'), measured.file);
    }
    if (name === 'private') {
      expect(
        `${label}: a private file says so, as a warning`,
        measured.summaryWarn && measured.summary.startsWith('Closed to Search engines, AI training, and AI search.'),
        measured.summary,
      );
      expect(`${label}: the rule that hides the site is marked`, measured.hidesSite === 1, measured.hidesSite);
      continue;
    }
    if (name === 'empty') {
      const notice = measured.notice;
      expect(
        `${label}: the notice's button keeps a plain button's height, with 6px of the card above and below`,
        notice !== undefined &&
          Math.abs(notice.height - notice.standard) <= 0.5 &&
          notice.above >= 6 - 0.5 &&
          notice.below >= 6 - 0.5 &&
          Math.abs(notice.above - notice.below) <= 0.5,
        notice,
      );
      expect(
        `${label}: an empty file is open to every kind`,
        !measured.summaryWarn && measured.summary.startsWith('Open to Search engines, AI training, and AI search.'),
        measured.summary,
      );
      continue;
    }
    if (name === 'route-code') {
      expect(`${label}: read only, no menus and no chevrons`, measured.menus === 0 && measured.chevrons === 0, measured);
      continue;
    }
    expect(
      `${label}: the "Who can visit" tip explains the presets beside it`,
      measured.sections.some((section) => section.title === 'Who can visit' && section.tip.includes('Set many crawlers at once.')),
      measured.sections,
    );
    expect(
      `${label}: the summary leads`,
      measured.summary?.startsWith('Partly open to Search engines, AI training, and AI search.') && !measured.summaryWarn,
      measured.summary,
    );
    expect(`${label}: no rule here hides the site from search engines`, measured.hidesSite === 0, measured.hidesSite);
    expect(
      `${label}: each rule's code line sits 6px or more under its controls, which carry no tip, its path in the picker`,
      measured.ruleBlocks.length === (name === 'long' ? 3 : 2) &&
        measured.ruleBlocks.every((block) => block.gap !== undefined && block.gap >= 6 - 0.5 && block.kindTips === 0) &&
        measured.ruleBlocks[0]?.picker === 'custom' &&
        measured.ruleBlocks.slice(1).every((block) => block.picker === 'choice'),
      measured.ruleBlocks,
    );
    expect(`${label}: editable, every group has its menu and chevron`, measured.menus >= 4 && measured.chevrons === 3, measured.menus);
    expect(
      `${label}: only GPTBot (and the long-named crawler the file blocks) has its own rule`,
      JSON.stringify(measured.overrides) === (name === 'long' ? '["GPTBot","ExtremelyLongCustomResearchCrawlerNameBot"]' : '["GPTBot"]'),
      measured.overrides,
    );
    expect(
      `${label}: every other crawler inherits, showing the answer it gets inside its menu`,
      measured.inheriting === measured.crawlers.length - 1 - (name === 'long' ? 1 : 0) && JSON.stringify(measured.inheritWords) === '["Partly blocked"]',
      measured,
    );
    expect(
      `${label}: an inherited answer's tip says what it follows`,
      measured.tips.length > 0 && measured.tips.every((tip) => tip.startsWith('Follows ')),
      measured.tips,
    );
    // The top-level row's icon starts on the heading's left edge; every row's menu and Presets share one right edge
    // and one width.
    const align = measured.align;
    expect(
      `${label}: Everyone's icon starts on the heading's left edge`,
      align.headingLeft !== undefined && align.everyoneIconLeft !== undefined && Math.abs(align.headingLeft - align.everyoneIconLeft) <= 0.5,
      align,
    );
    expect(
      `${label}: Presets and every row's menu end on one right edge, at one width`,
      align.presetsRight !== undefined &&
        align.cellRights.every((right) => right !== undefined && Math.abs(right - align.presetsRight) <= 0.5) &&
        (narrow || align.cellWidths.every((cellWidth) => cellWidth !== undefined && Math.abs(cellWidth - align.presetsWidth) <= 0.5)),
      align,
    );
    // Every group and listed crawler shows its whole name even at the right panel's least width. Two may ellipsize: a
    // name no list knows (the long custom crawler) and "Google-Extended (Gemini)", whose parenthesis alone is wider
    // than any menu cut could free; both keep their whole name in the row's tip.
    const MAY_ELLIPSIZE = ['ExtremelyLongCustomResearchCrawlerNameBot', 'Google-Extended (Gemini)'];
    expect(
      `${label}: common names show whole`,
      measured.names.filter((each) => !MAY_ELLIPSIZE.includes(each.text)).every((each) => !each.cut),
      measured.names.filter((each) => each.cut).map((each) => each.text + ' +' + each.need),
    );
    expect(
      `${label}: the link mark shows inside the menu, or gives way to the tip in a narrow panel`,
      width >= 380 || width < NARROW_PX ? measured.linkMarks === measured.inheritCells : measured.linkMarks === 0,
      measured.linkMarks,
    );
    const rows = new Map(measured.crawlers.map((row) => [row.agent, row]));
    for (const [agent, slug] of Object.entries(LISTED_MARKS)) {
      const row = rows.get(agent);
      expect(
        `${label}: ${agent} shows the ${slug} mark as a decorative data-URL image in a 20px tile`,
        row?.logo === slug && row.image?.alt === '' && row.image.data && row.image.loaded && JSON.stringify(row.size) === '[20,20]',
        row,
      );
    }
    for (const [agent, icon] of Object.entries(LISTED_ICONS)) {
      const row = rows.get(agent);
      expect(
        `${label}: ${agent} falls back to the Central ${icon} icon in the same tile`,
        row?.icon === icon && row.image === undefined && JSON.stringify(row.size) === '[20,20]',
        row,
      );
    }
    if (name !== 'plain' && name !== 'long') {
      continue;
    }
    expect(`${label}: the pointer reached the hovered row`, each.hovered === true, each.hovered);
    expect(
      `${label}: one fill on the hovered row, none added over its menu`,
      each.hover?.row !== 'rgba(0, 0, 0, 0)' && each.hover?.menu === 'rgba(0, 0, 0, 0)',
      each.hover,
    );
    expect(
      `${label}: Down moves to the next row, one tab stop, with the focus ring`,
      each.keyDown?.row === 'search' && each.keyDown.tabStops === 1 && each.keyDown.outline === 'solid',
      each.keyDown,
    );
    expect(`${label}: Right opens a group`, each.keyExpand?.row === 'search' && each.keyExpand.expanded.search === 'true', each.keyExpand);
    expect(`${label}: Right again steps into it`, each.keyInto?.row === 'crawler:Googlebot', each.keyInto);
    expect(`${label}: Left steps back out to the group`, each.keyOut?.row === 'search' && each.keyOut.expanded.search === 'true', each.keyOut);
    expect(`${label}: Left again closes it`, each.keyCollapse?.row === 'search' && each.keyCollapse.expanded.search === 'false', each.keyCollapse);
    expect(`${label}: Space opens and closes a group`, each.keySpace?.expanded.search === 'true', each.keySpace);
    expect(`${label}: Enter opens the row's menu`, each.keyEnter?.menu === true, each.keyEnter);
  }
  for (const each of output.cases.filter((one) => one.name === 'plain')) {
    const label = `plain at ${each.width}px`;
    expect(
      `${label}: an override's menu offers its own reset first`,
      each.menu?.open &&
        each.menu.options[0]?.startsWith('Reset to Everyone') &&
        each.menu.options.includes('Allowed') &&
        each.menu.options.includes('Blocked'),
      each.menu,
    );
    expect(`${label}: a linked row's menu offers "Same as Everyone" first`, each.menuInherit?.options[0]?.startsWith('Same as Everyone'), each.menuInherit);
    expect(
      `${label}: three presets`,
      each.presets?.options.length === 3 &&
        each.presets.options[0].startsWith('Open to everyone') &&
        each.presets.options[1].startsWith('Block AI training') &&
        each.presets.options[2].startsWith('Private'),
      each.presets,
    );
    // The presets menu's descriptions wrap inside a menu bounded by the panel; it never spills over the canvas.
    const presets = each.presets;
    expect(
      `${label}: the presets menu stays inside the panel, hung from its trigger's right edge`,
      presets !== undefined &&
        presets.menu.right <= presets.panel.right + 0.5 &&
        presets.menu.width <= presets.panel.width - 16 + 0.5 &&
        // Hung from the trigger's right edge wherever the panel leaves the room; a narrower one keeps it inside.
        (presets.panel.width < NARROW_PX || Math.abs(presets.menu.right - presets.trigger.right) <= 0.5),
      presets,
    );
    expect(
      `${label}: the presets' descriptions wrap to at most two lines, none cut`,
      presets !== undefined &&
        presets.descriptionLines.every((lines) => lines <= 2) &&
        presets.descriptionLines.some((lines) => lines === 2) &&
        presets.descriptionsCut === 0,
      presets,
    );
    expect(
      `${label}: Private shutting search engines out is confirmed first, and nothing is written before`,
      each.privatePreset?.dialog === 'Block search engines?' && each.privatePreset.sent.length === 0,
      each.privatePreset,
    );
    expect(
      `${label}: rules are added in a dialog named for their crawlers`,
      each.addDialog?.open && each.addDialog.title === 'Add rules for Everyone',
      each.addDialog,
    );
    expect(
      `${label}: a new rule starts at Block where the group allows everything, and writes the line its preview shows`,
      each.added?.kindBefore === 'Block' &&
        each.added.preview === 'Disallow: /services' &&
        JSON.stringify(each.submitted?.sent) === JSON.stringify([{ op: 'add-rules', group: 0, kind: 'disallow', paths: ['/services'] }]) &&
        each.submitted.closed,
      [each.added, each.submitted],
    );
    expect(
      `${label}: the preview shows the exact file, highlighted`,
      each.preview?.highlighted && each.preview.text.includes('User-agent: GPTBot'),
      each.preview,
    );
  }
  const plain = output.cases.find((each) => each.name === 'plain' && each.width === 380);
  if (plain !== undefined) {
    const toggled = plain.toggled ?? {};
    expect('a group row is a tree item with a pointer', toggled.role === 'treeitem' && toggled.cursor === 'pointer', toggled);
    expect('the menu in a group row opens without opening or closing the group', toggled.menu === true && toggled.afterMenu === toggled.before, toggled);
    expect(
      'a click on the name, and on the row, open and close the group',
      toggled.afterName !== toggled.before && toggled.afterSecond === toggled.before,
      toggled,
    );
    expect(
      "the reset in GPTBot's menu sends it back to Everyone",
      JSON.stringify(plain.reset) === JSON.stringify([{ op: 'access', agents: ['GPTBot'], access: 'default' }]),
      plain.reset,
    );
    expect(
      'the Sitemap section opens the Sitemap screen',
      JSON.stringify(plain.opened) === JSON.stringify([['files', 'public/robots.txt'], ['sitemap']]) ||
        JSON.stringify(plain.opened) === JSON.stringify([['code', 'public/robots.txt', undefined], ['sitemap']]) ||
        (Array.isArray(plain.opened) && JSON.stringify(plain.opened.at(-1)) === '["sitemap"]'),
      plain.opened,
    );
  }
  const route = output.cases.find((each) => each.name === 'route' && each.width === 380);
  if (route !== undefined) {
    expect(
      'route: the file opens in the code window at its rules',
      JSON.stringify(route.opened?.[0]) === JSON.stringify(['code', 'src/pages/robots.txt.ts', 4]),
      route.opened,
    );
    expect(
      'route: a change asks for a dry run first, and the review names the file',
      route.review?.title === 'Review changes to src/pages/robots.txt.ts' &&
        JSON.stringify(route.review.sentBefore) === JSON.stringify([{ dryRun: true, op: 'access' }]),
      route.review,
    );
    expect(
      'route: only Save writes, once',
      route.saved?.open === false &&
        JSON.stringify(route.saved.sent) ===
          JSON.stringify([
            { dryRun: true, op: 'access' },
            { dryRun: false, op: 'access' },
          ]),
      route.saved,
    );
  }
  return failures;
}

(() => {
  let electronPath;
  try {
    electronPath = require('electron');
  } catch {
    electronPath = undefined;
  }
  if (typeof electronPath !== 'string') {
    console.log('robots-editor-chromium: skipped  [needs the Electron binary]');
    return;
  }
  const directory = repoPath('node_modules/.stacki-test/robots-editor-chromium');
  fs.rmSync(directory, { recursive: true, force: true });
  fs.mkdirSync(directory, { recursive: true });
  const shots = process.env['STACKI_ROBOTS_SHOTS'];
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-robots-editor-profile-'));
  try {
    buildSync({
      stdin: { contents: HARNESS, resolveDir: repoPath('.'), loader: 'tsx', sourcefile: 'harness.tsx' },
      bundle: true,
      outfile: path.join(directory, 'harness.js'),
      platform: 'browser',
      format: 'iife',
      logLevel: 'silent',
      loader: { '.woff2': 'file', '.woff': 'file', '.ttf': 'file', '.svg': 'file', '.png': 'file' },
      define: { 'process.env.NODE_ENV': '"production"' },
    });
    fs.writeFileSync(path.join(directory, 'steps.js'), STEPS);
    fs.writeFileSync(path.join(directory, 'host.html'), HOST);
    const probe = path.join(directory, 'probe.js');
    fs.writeFileSync(probe, PROBE(directory, profile, shots));
    const environment = { ...process.env };
    delete environment.ELECTRON_RUN_AS_NODE;
    const run = runElectronProbe(electronPath, [probe], { env: environment });
    const line = (run.stdout || '').split('\n').find((each) => each.startsWith('RESULT '));
    const failures = [];
    if (line === undefined) {
      failures.push(`the browser probe ran (exit ${String(run.status)})\n    ${(run.stderr || '').slice(0, 800)}`);
    } else {
      const output = JSON.parse(fs.readFileSync(path.join(directory, line.slice('RESULT '.length)), 'utf8'));
      if (output.error !== undefined) {
        failures.push(`the probe ran to the end\n    ${output.error}`);
      } else {
        failures.push(...check(output));
      }
    }
    if (failures.length > 0) {
      console.error(`robots-editor-chromium: ${failures.length} checks failed\n  ${failures.slice(0, 40).join('\n  ')}`);
      process.exitCode = 1;
    } else {
      console.log(`robots-editor-chromium: passed  [screenshots in ${directory}]`);
    }
  } finally {
    fs.rmSync(profile, { recursive: true, force: true });
  }
})();
