// Selecting, copying, cutting and pasting across the data chips in a Content field.
//
//   node test/renderer/props/richChipSelection.test.js
//
// Goal: words and purple `{expression}` chips select together as one range, by a real mouse
// drag (from a word and from a chip), Shift+click, Shift+arrow keys, Select All and a double
// click on a chip, and every chip in the range shows a fill. A copy puts the selection on the
// clipboard as readable text and HTML, with each chip as its `{expression}`, and as Stacki's
// own payload; a paste of that payload into the same field or another one draws the same
// chips, a cut takes the chips out, and Backspace over the range removes them too. A paste of
// foreign text is unchanged (braces stay words), and an invalid payload is ignored for the
// text beside it. A plain click on a chip still opens its menu.
//
// Method: the real RichContent is mounted three times in a hidden Electron window with the
// app's stylesheet, each field's last emitted nodes recorded. Mouse and key input is real
// (webContents.sendInputEvent); clipboard events are dispatched as a shortcut produces them,
// a ClipboardEvent carrying a DataTransfer, and what the field wrote on it is read back. One
// round trip goes through the window's own Copy and Paste and the system clipboard, whose
// text is saved before and put back after. Set STACKI_CHIP_SHOTS to a folder to keep a
// screenshot of the selected state.

const fs = require('fs');
const path = require('path');
const { ROOT, repoPath } = require('../../helpers/sources.js');
const { removeFolder } = require('../../helpers/removeFolder.ts');

const failures = [];
let checked = 0;
const check = (what, condition, detail) => {
  checked++;
  if (!condition) {
    failures.push(`  ${what}${detail ? `\n    ${detail}` : ''}`);
  }
};

const TYPE = 'application/x-stacki-inline+json';
const SENTENCE = [
  { kind: 'text', value: 'Hello ' },
  { kind: 'expr', value: '{title}' },
  { kind: 'text', value: ' ' },
  { kind: 'expr', value: '{text}' },
  { kind: 'text', value: ' world' },
];
const FIELDS = [SENTENCE, [{ kind: 'text', value: 'Other ' }], SENTENCE];

(async () => {
  const esbuild = require('esbuild');
  const buildDirectory = repoPath('node_modules/.stacki-test/rich-chip-selection');
  fs.mkdirSync(buildDirectory, { recursive: true });
  const entry = `
    import React from 'react'
    import { createRoot } from 'react-dom/client'
    import RichContent from './src/features/props/RichContent'
    import './src/app/styles.css'

    const fields = ${JSON.stringify(FIELDS)}
    window.saved = fields.map(() => undefined)
    function Field({ index }) {
      const [nodes, setNodes] = React.useState(fields[index])
      return <RichContent nodes={nodes} onChange={(next) => { window.saved[index] = next; setNodes(next) }} />
    }
    const field = (index) => document.querySelector('#field-' + index + ' .rich-content')
    const chips = (index) => [...field(index).querySelectorAll('.expr-chip')]
    const rect = (element) => { const box = element.getBoundingClientRect(); return { x: box.x, y: box.y, width: box.width, height: box.height } }
    const firstText = (index) => [...field(index).childNodes].find((node) => node.nodeType === 3)
    const lastText = (index) => [...field(index).childNodes].reverse().find((node) => node.nodeType === 3)
    // The point on screen of a character in a text node of the field.
    // The point on screen at the leading edge of a character, or just past the trailing edge of the last one.
    const charPoint = (node, offset, side) => {
      const range = document.createRange()
      range.setStart(node, offset)
      range.setEnd(node, offset + 1)
      const box = range.getBoundingClientRect()
      return { x: side === 'after' ? box.x + box.width + 1 : box.x + 1, y: box.y + box.height / 2 }
    }
    const state = (index) => {
      const selection = getSelection()
      const range = selection.rangeCount ? selection.getRangeAt(0) : undefined
      return {
        text: selection.toString(),
        collapsed: selection.isCollapsed,
        inField: range !== undefined && field(index).contains(range.commonAncestorContainer),
        chipsInRange: chips(index).filter((chip) => selection.containsNode(chip, false)).length,
        chipsMarked: chips(index).filter((chip) => chip.classList.contains('is-selected')).length,
        chipFill: chips(index).map((chip) => getComputedStyle(chip).backgroundColor),
        menu: document.querySelector('.bind-menu') !== null,
      }
    }
    const caretAt = (index, where) => {
      field(index).focus()
      const range = document.createRange()
      if (where === 'start') { range.setStart(firstText(index), 0) } else { range.selectNodeContents(field(index)); range.collapse(false) }
      range.collapse(where === 'start')
      getSelection().removeAllRanges()
      getSelection().addRange(range)
    }
    const selectAll = (index) => { field(index).focus(); getSelection().selectAllChildren(field(index)) }
    const clip = (index, type, entries) => {
      const data = new DataTransfer()
      for (const [key, value] of Object.entries(entries || {})) { data.setData(key, value) }
      const event = new ClipboardEvent(type, { clipboardData: data, bubbles: true, cancelable: true })
      field(index).dispatchEvent(event)
      return { plain: data.getData('text/plain'), html: data.getData('text/html'), stacki: data.getData('${TYPE}'), handled: event.defaultPrevented }
    }
    const exprs = (index) => chips(index).map((chip) => chip.getAttribute('data-expr'))
    window.probe = { field, chips: exprs, rect: (index, which) => rect(which === 'field' ? field(index) : chips(index)[which]),
      startPoint: (index) => charPoint(firstText(index), 0), endPoint: (index) => { const node = lastText(index); return charPoint(node, node.textContent.length - 1, 'after') },
      state, caretAt, selectAll, clip, html: (index) => field(index).innerHTML }
    createRoot(document.getElementById('root')).render(
      <div style={{ width: 420, padding: 16 }}>
        {fields.map((_, index) => <div key={index} id={'field-' + index} style={{ marginBottom: 12 }}><Field index={index} /></div>)}
      </div>
    )
  `;
  await esbuild.build({
    stdin: { contents: entry, resolveDir: ROOT, loader: 'jsx' },
    outfile: path.join(buildDirectory, 'bundle.js'),
    bundle: true,
    format: 'iife',
    jsx: 'automatic',
    loader: { '.svg': 'dataurl', '.woff2': 'dataurl', '.png': 'dataurl' },
    logLevel: 'silent',
  });
  fs.writeFileSync(
    path.join(buildDirectory, 'index.html'),
    '<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="bundle.css">' +
      '<style>body{margin:0;background:#1e1e1e}</style><div id="root"></div><script src="bundle.js"></script>',
  );

  const electronPath = (() => {
    try {
      return require('electron');
    } catch {
      return undefined;
    }
  })();
  if (typeof electronPath !== 'string') {
    console.log('rich-chip-selection: skipped — no Electron to run the field in');
    return;
  }
  const shots = process.env['STACKI_CHIP_SHOTS'] ?? '';
  if (shots !== '') {
    fs.mkdirSync(shots, { recursive: true });
  }
  const userData = fs.mkdtempSync(path.join(require('os').tmpdir(), 'stacki-chip-selection-'));
  const scriptPath = path.join(buildDirectory, 'probe.js');
  fs.writeFileSync(
    scriptPath,
    `const { app, BrowserWindow, clipboard } = require('electron');
const { capturePageRetrying } = require(${JSON.stringify(repoPath('test/helpers/capturePage.js'))});
     const fs = require('fs');
     const path = require('path');
     app.setPath('userData', ${JSON.stringify(userData)});
     app.on('window-all-closed', () => app.quit());
     const out = {};
     const { waitFor } = require(${JSON.stringify(repoPath('test/helpers/waitFor.js'))});
     app.whenReady().then(async () => {
       const win = new BrowserWindow({ show: false, width: 460, height: 400, webPreferences: { offscreen: true } });
       await win.loadFile(${JSON.stringify(path.join(buildDirectory, 'index.html'))});
       win.webContents.focus();
       const js = (code) => win.webContents.executeJavaScript(code);
       const call = (name, ...args) => js('window.probe.' + name + '(' + args.map((arg) => JSON.stringify(arg)).join(',') + ')');
       const frame = () => js('new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))))');
       const send = (event) => win.webContents.sendInputEvent(event);
       const at = (point) => ({ x: Math.round(point.x), y: Math.round(point.y) });
       const press = async (point, options = {}) => {
         const modifiers = options.modifiers || [];
         const clickCount = options.clickCount || 1;
         send({ type: 'mouseDown', button: 'left', clickCount, modifiers, ...at(point) });
         send({ type: 'mouseUp', button: 'left', clickCount, modifiers, ...at(point) });
         await frame();
       };
       const drag = async (from, to) => {
         send({ type: 'mouseMove', ...at(from) });
         send({ type: 'mouseDown', button: 'left', clickCount: 1, ...at(from) });
         for (let step = 1; step <= 8; step++) {
           const point = { x: from.x + ((to.x - from.x) * step) / 8, y: from.y + ((to.y - from.y) * step) / 8 };
           send({ type: 'mouseMove', button: 'left', modifiers: ['leftButtonDown'], ...at(point) });
         }
         send({ type: 'mouseUp', button: 'left', clickCount: 1, ...at(to) });
         await frame();
       };
       const key = async (keyCode, modifiers = [], times = 1) => {
         for (let index = 0; index < times; index++) {
           send({ type: 'keyDown', keyCode, modifiers });
           send({ type: 'keyUp', keyCode, modifiers });
         }
         await frame();
       };
       const clearSelection = () => js('getSelection().removeAllRanges(), document.activeElement && document.activeElement.blur(), true');

       // A drag from the first word to the last, over both chips and the space between them.
       out.dragFromWord = await (async () => { await drag(await call('startPoint', 0), await call('endPoint', 0)); return call('state', 0); })();
       if (${JSON.stringify(shots)} !== '') {
         win.webContents.invalidate();
         await frame();
         const image = await capturePageRetrying(win.webContents, { x: 0, y: 0, width: 460, height: 80 });
         fs.writeFileSync(path.join(${JSON.stringify(shots)}, 'chips-selected.png'), image.toPNG());
       }
       await clearSelection();

       // A drag that starts on the first chip and ends on the last word.
       const chip0 = await call('rect', 0, 0);
       out.dragFromChip = await (async () => { await drag({ x: chip0.x + chip0.width / 2, y: chip0.y + chip0.height / 2 }, await call('endPoint', 0)); return call('state', 0); })();
       await clearSelection();

       // A plain click on a chip still opens its menu, and Escape closes it.
       await press({ x: chip0.x + chip0.width / 2, y: chip0.y + chip0.height / 2 });
       out.click = await call('state', 0);
       await key('Escape');
       await waitFor({ what: 'the chip menu to close', read: () => call('state', 0), until: (state) => state.menu === false });

       // Shift+click: a caret before the first word, then Shift+click past the chips.
       await press(await call('startPoint', 0));
       await press(await call('endPoint', 0), { modifiers: ['shift'] });
       out.shiftClick = await call('state', 0);
       await clearSelection();

       // Shift+click that lands on a chip.
       await press(await call('startPoint', 0));
       const chip1 = await call('rect', 0, 1);
       await press({ x: chip1.x + chip1.width - 2, y: chip1.y + chip1.height / 2 }, { modifiers: ['shift'] });
       out.shiftClickChip = await call('state', 0);
       await clearSelection();

       // Shift+Right from the start: "Hello " (6), the chip (1), " " (1), the chip (1).
       await call('caretAt', 0, 'start');
       await key('Right', ['shift'], 9);
       out.shiftArrows = await call('state', 0);
       await clearSelection();

       // The window's own Select All.
       await js('window.probe.field(0).focus(), true');
       win.webContents.selectAll();
       await frame();
       out.selectAll = await call('state', 0);
       await clearSelection();

       // A double click on a chip takes the chip.
       await press({ x: chip1.x + chip1.width / 2, y: chip1.y + chip1.height / 2 });
       await key('Escape');
       await press({ x: chip1.x + chip1.width / 2, y: chip1.y + chip1.height / 2 }, { clickCount: 2 });
       out.doubleClick = await call('state', 0);
       await clearSelection();

       // Copy across the chips, then paste into another field and back into the same one.
       await drag(await call('startPoint', 0), await call('endPoint', 0));
       out.copied = await call('clip', 0, 'copy');
       await call('caretAt', 1, 'end');
       out.pasteOther = await call('clip', 1, 'paste', { 'text/plain': out.copied.plain, 'text/html': out.copied.html, ${JSON.stringify(TYPE)}: out.copied.stacki });
       out.otherChips = await call('chips', 1);
       out.otherSaved = await js('window.saved[1]');
       await call('caretAt', 0, 'end');
       await call('clip', 0, 'paste', { 'text/plain': out.copied.plain, 'text/html': out.copied.html, ${JSON.stringify(TYPE)}: out.copied.stacki });
       out.sameChips = await call('chips', 0);

       // Foreign text with braces pastes as words; an invalid payload is ignored for the text beside it.
       await call('caretAt', 1, 'end');
       const before = (await call('chips', 1)).length;
       await call('clip', 1, 'paste', { 'text/plain': ' plain {not} words' });
       out.foreignChips = (await call('chips', 1)).length - before;
       out.foreignSaved = await js('window.saved[1]');
       await call('caretAt', 1, 'end');
       await call('clip', 1, 'paste', { 'text/plain': ' fallback', ${JSON.stringify(TYPE)}: JSON.stringify({ format: 'stacki-inline', version: 1, nodes: [{ kind: 'element', name: 'script', children: [] }] }) });
       out.invalidChips = (await call('chips', 1)).length - before;
       out.invalidHtml = await call('html', 1);

       // The window's own Copy and Paste, through the system clipboard; the text a person had there is put back.
       const saved = await clipboard.readText();
       try {
         await call('selectAll', 2);
         await clipboard.clear();
         win.webContents.copy();
         await waitFor({ what: 'Copy to reach the clipboard', read: () => clipboard.readText(), until: (text) => text !== '' });
         out.nativeCopied = await clipboard.readText();
         await call('selectAll', 1);
         win.webContents.paste();
         await waitFor({ what: 'Paste to draw the chips', read: () => call('chips', 1), until: (chips) => chips.length === 2 });
         out.nativeChips = await call('chips', 1);
       } finally {
         if (saved === '') {
           await clipboard.clear();
         } else {
           await clipboard.writeText(saved);
         }
       }
       // Cut across the chips in the third field.
       await call('selectAll', 2);
       out.cut = await call('clip', 2, 'cut');
       out.cutChips = await call('chips', 2);
       out.cutSaved = await js('window.saved[2]');
       // Paste it back, then Backspace over a drag across the chips.
       await call('clip', 2, 'paste', { ${JSON.stringify(TYPE)}: out.cut.stacki, 'text/plain': out.cut.plain });
       out.cutBack = await call('chips', 2);
       await drag(await call('startPoint', 2), await call('endPoint', 2));
       await key('Backspace');
       out.backspaceChips = await call('chips', 2);
       out.backspaceSaved = await js('window.saved[2]');

       console.log(JSON.stringify(out));
       app.quit();
     }).catch((error) => {
       console.error(String(error && error.stack ? error.stack : error));
       console.error(JSON.stringify(out));
       app.exit(1);
     });`,
  );

  const { spawnSync } = require('child_process');
  const environment = { ...process.env };
  delete environment['ELECTRON_RUN_AS_NODE'];
  const run = spawnSync(electronPath, [scriptPath, '--use-mock-keychain'], { encoding: 'utf8', timeout: 120000, env: environment });
  removeFolder(userData);
  const line = (run.stdout || '').split('\n').find((candidate) => candidate.trim().startsWith('{'));
  if (!line) {
    check('the probe ran in a browser', false, (run.stderr || run.stdout || '').slice(0, 1200));
  } else {
    const out = JSON.parse(line);
    const spans = (state, what) => {
      check(`${what}: the selection is in the field`, state.inField === true, JSON.stringify(state));
      check(`${what}: both chips are inside the selection`, state.chipsInRange === 2, JSON.stringify(state));
      check(`${what}: both chips show the selected fill`, state.chipsMarked === 2, JSON.stringify(state));
    };
    spans(out.dragFromWord, 'drag from a word');
    check(
      'the selected fill differs from the resting chip',
      out.dragFromWord.chipFill.every((fill) => fill === 'rgba(146, 116, 255, 0.85)'),
      JSON.stringify(out.dragFromWord.chipFill),
    );
    spans(out.dragFromChip, 'drag from a chip');
    check('a drag from a chip opens no menu', out.dragFromChip.menu === false);
    check('a click on a chip opens its menu', out.click.menu === true, JSON.stringify(out.click));
    check('a click on a chip selects nothing', out.click.collapsed === true || out.click.inField === false, JSON.stringify(out.click));
    spans(out.shiftClick, 'shift+click');
    spans(out.shiftClickChip, 'shift+click on a chip');
    spans(out.shiftArrows, 'shift+arrows');
    spans(out.selectAll, 'select all');
    check('a double click takes the chip', out.doubleClick.chipsInRange === 1 && out.doubleClick.chipsMarked === 1, JSON.stringify(out.doubleClick));

    check('a copy is the field’s own', out.copied.handled === true);
    check('a copy writes each chip as its {expression} in plain text', out.copied.plain === 'Hello {title} {text} world', JSON.stringify(out.copied.plain));
    check('a copy writes readable HTML', out.copied.html.includes('{title}') && !out.copied.html.includes('expr-chip'), JSON.stringify(out.copied.html));
    check('a copy writes the Stacki payload', out.copied.stacki.includes('"{title}"'), JSON.stringify(out.copied.stacki));
    check('a paste into another field is the field’s own', out.pasteOther.handled === true);
    check(
      'a paste into another field draws the chips',
      JSON.stringify(out.otherChips) === JSON.stringify(['{title}', '{text}']),
      JSON.stringify(out.otherChips),
    );
    check(
      'a paste into another field writes the bindings',
      Array.isArray(out.otherSaved) &&
        out.otherSaved
          .filter((node) => node.kind === 'expr')
          .map((node) => node.value)
          .join() === '{title},{text}',
      JSON.stringify(out.otherSaved),
    );
    check('a paste into the same field adds the chips', out.sameChips.length === 4, JSON.stringify(out.sameChips));
    check('foreign text with braces pastes as words', out.foreignChips === 0, JSON.stringify(out.foreignSaved));
    check('foreign text is written as pasted', JSON.stringify(out.foreignSaved).includes('plain {not} words'), JSON.stringify(out.foreignSaved));
    check('an invalid payload draws no chips', out.invalidChips === 0, out.invalidHtml);
    check('an invalid payload leaves the text beside it', out.invalidHtml.includes('fallback') && !out.invalidHtml.includes('script'), out.invalidHtml);

    check('a cut copies the chips', out.cut.stacki.includes('"{text}"'), JSON.stringify(out.cut));
    check('a cut takes the chips out', out.cutChips.length === 0, JSON.stringify(out.cutChips));
    check('a cut writes what is left', Array.isArray(out.cutSaved) && out.cutSaved.every((node) => node.kind !== 'expr'), JSON.stringify(out.cutSaved));
    check('a cut pastes back as chips', out.cutBack.length === 2, JSON.stringify(out.cutBack));
    check('Backspace over a selection removes the chips', out.backspaceChips.length === 0, JSON.stringify(out.backspaceChips));
    check(
      'Backspace over a selection writes no binding',
      Array.isArray(out.backspaceSaved) && out.backspaceSaved.every((node) => node.kind !== 'expr'),
      JSON.stringify(out.backspaceSaved),
    );
    check('the window’s Copy puts readable text on the system clipboard', out.nativeCopied === 'Hello {title} {text} world', JSON.stringify(out.nativeCopied));
    check(
      'the window’s Paste draws the chips again',
      JSON.stringify(out.nativeChips) === JSON.stringify(['{title}', '{text}']),
      JSON.stringify(out.nativeChips),
    );
  }
  if (failures.length) {
    console.error(`rich-chip-selection: ${failures.length} of ${checked} failed\n${failures.join('\n')}`);
    process.exit(1);
  }
  console.log(`rich-chip-selection: ${checked} passed  [words and chips select, copy, cut and paste as one]`);
})();
