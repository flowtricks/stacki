// The variables sheet, mounted over a real stylesheet.
//
//   node test/renderer/variables/varsView.test.js [projectDir]
//
// The model decides what the tables are (see test/electron/project/cssVars.test.js); this checks
// the sheet actually draws them — a header per column, a row per name, a swatch
// where a value resolves to a colour — and that typing a new value into a cell
// writes it to the file it came from and nothing else.

const { toastMessages, toastNotices } = require('../../helpers/toastCapture');
const fs = require('fs');
const os = require('os');
const path = require('path');
const cssVars = require('#dist/electron/project/cssVars.js');
const { repoPath } = require('../../helpers/sources.js');
const { hostsIn } = require('../../helpers/urlHosts.js');

const failures = [];
let checked = 0;
const check = (what, condition, detail) => {
  checked++;
  if (!condition) {
    failures.push(`  ${what}${detail ? `\n    ${detail}` : ''}`);
  }
};
const settle = (ms = 0) => new Promise((resolve) => setTimeout(resolve, ms));

// The value of --too-steep: a fluid clamp too long for one source line, written into the
// sheet below as the single line it has always been.
const TOO_STEEP =
  'clamp(var(--too-steep-min) / 16 * 1rem, ((var(--too-steep-min) - ((var(--too-steep-max) - ' +
  'var(--too-steep-min)) / (1440 - 320) * 320)) / 16 * 1rem + ((var(--too-steep-max) - ' +
  'var(--too-steep-min)) / (1440 - 320)) * 100vw), var(--too-steep-max) / 16 * 1rem)';

const STYLESHEET = `/* ==========================================================================
   Tokens
   ========================================================================== */

:root {
  --_panel-private: #ff00ff;

  /* Curves */
  --ease-out-expo: cubic-bezier(0.16, 1, 0.3, 1);
  --ease-linear: linear;
  --duration-main: 260ms;

  /* Swatches */
  --light-100: #ffffff;
  --dark-900: #1f1d1e;
  --brand-500: #c6fb50;
  /* The ordinary way to write a tint: a colour that is knowable and is not a
     literal. */
  --tint-100: color-mix(in srgb, var(--brand-500), white 80%);

  /* Fluid */
  --too-steep: ${TOO_STEEP};
  --too-steep-min: 16;
  --too-steep-max: 64;
  --no-rem: clamp(1rem, 0rem + 2vw, 2rem);
  --fine: clamp(1rem, 0.5rem + 1vw, 2rem);

  /* Heading styles */
  --h1: clamp(var(--h1-min) * 1rem, calc(1rem + var(--h1-min) * 1vw), var(--h1-max) * 1rem);
  --h1-line-height: 1;
  --h1-margin-top: 2rem;
  --h2: 2rem;
  --h2-line-height: 1.1;
  --h2-margin-top: 1.5rem;
}

:root,
.theme-light {
  --background: var(--light-100);
  --text: var(--dark-900);
  --selection-background: var(--text);
  --selection-text: var(--background);
}

.theme-dark {
  --background: var(--dark-900);
  --text: var(--light-100);
  --selection-background: var(--text);
  --selection-text: var(--background);
}
`;

(async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-vars-'));
  fs.mkdirSync(path.join(directory, 'src', 'styles'), { recursive: true });
  const file = path.join(directory, 'src', 'styles', 'tokens.css');
  fs.writeFileSync(file, STYLESHEET);

  const esbuild = require('esbuild');
  const buildDirectory = repoPath('node_modules/.stacki-test');
  fs.mkdirSync(buildDirectory, { recursive: true });
  const bundlePath = path.join(buildDirectory, 'vars-view.bundle.js');
  await esbuild.build({
    entryPoints: [repoPath('src/features/variables/VariablesView.tsx')],
    outfile: bundlePath,
    inject: [repoPath('test/helpers/toastCaptureEntry.js')],
    bundle: true,
    format: 'cjs',
    platform: 'node',
    jsx: 'automatic',
    external: ['react', 'react-dom', 'react/jsx-runtime'],
    logLevel: 'silent',
  });

  const { JSDOM } = require('jsdom');
  const dom = new JSDOM('<!doctype html><div id="root"></div>', { pretendToBeVisual: true });
  require('../../helpers/popupDom').installPopupDOM(dom.window);
  global.window = dom.window;
  global.document = dom.window.document;
  global.navigator = dom.window.navigator;
  global.IS_REACT_ACT_ENVIRONMENT = true;
  // The reorder hook asks whether an event target is an Element, and jsdom's
  // classes only live on its window.
  global.Element = dom.window.Element;
  global.HTMLElement = dom.window.HTMLElement;
  global.Node = dom.window.Node;
  // A committed value is pushed through the input's native setter.
  global.HTMLInputElement = dom.window.HTMLInputElement;

  const toasts = [];
  // What the sheet hands the app to undo with.
  const commands = [];
  dom.window.avb = {
    cssVariables: async () => cssVars.readVariables(directory),
    addCssVariables: async ({ adds }) => {
      let last = { ok: true };
      for (const add of adds) {
        last = cssVars.addVariable(directory, add);
      }
      return last;
    },
    setCssVariable: async ({ projectPath, ...edit }) => cssVars.setVariable(directory, edit),
    moveCssVariables: async ({ moves }) => {
      let last = { ok: true };
      // The same split the main process makes: a group carries names, a row
      // does not.
      for (const move of moves) {
        last = move.names ? cssVars.moveSection(directory, move) : cssVars.moveVariable(directory, move);
      }
      return last;
    },
    renameCssVariables: async ({ renames }) => cssVars.renameVariables(directory, { renames }),
    setCssSectionTitle: async ({ projectPath, ...edit }) => cssVars.setSectionTitle(directory, edit),
    removeCssSection: async ({ projectPath, ...edit }) => cssVars.removeSection(directory, edit),
    addCssSection: async ({ projectPath, ...edit }) => cssVars.addSection(directory, edit),
    moveCssHeading: async ({ projectPath, ...edit }) => cssVars.moveHeading(directory, edit),
    writeStyleFile: async ({ filePath, css }) => {
      fs.writeFileSync(String(filePath), css);
      return { ok: true };
    },
    onCssChanged: () => () => {},
    // What the style panel's variable picker reads. The sheet borrows that
    // control for its fields, so the chip only resolves if this answers.
    listStyleFiles: async () => ({
      files: [{ path: file, rel: 'src/styles/tokens.css', name: 'tokens.css' }],
    }),
    listAstroStyleFiles: async () => ({ files: [] }),
    // The picker asks for the stylesheet it knows about; the undo path asks for
    // whichever file an edit touched, by path.
    readStyleFile: async (filePath) => ({
      css: fs.readFileSync(typeof filePath === 'string' ? filePath : file, 'utf8'),
    }),
  };

  const React = require('react');
  const { createRoot } = require('react-dom/client');
  const { act } = require('react');
  const VariablesView = require(bundlePath).default;

  const container = dom.window.document.getElementById('root');
  const reactRoot = createRoot(container);
  const all = (selector) => [...container.querySelectorAll(selector)];
  const find = (selector) => container.querySelector(selector);
  const texts = (selector) => all(selector).map((node) => node.textContent);
  // The name cell carries a glyph named by its tip (VariableTypeIcon), never by text inside the name.
  const rowNames = () => all('.vars-name-text').map((node) => node.textContent);

  const show = async (index) =>
    act(async () => {
      reactRoot.render(
        React.createElement(VariablesView, {
          project: { path: directory },
          selected: { file: 'src/styles/tokens.css', index },
          hidden: false,
          onClose: () => {},
          showToast: (message) => toasts.push(message),
          onRecordUndo: (cmd) => commands.push(cmd),
        }),
      );
      await settle(40);
    });

  // --- the :root group: a comment section and a family table ----------------
  await show(0);
  check('the sheet renders', !!find('.vars-table'), container.innerHTML.slice(0, 200));
  check('private variables are absent from the sheet', !rowNames().some((name) => name.includes('_panel-private')), rowNames().join('|'));
  check('a comment becomes a heading', texts('.vars-section').includes('Swatches'), texts('.vars-section').join());
  check('swatch names are rows', rowNames().includes('light-100'), rowNames().join('|'));
  check('a colour gets a swatch', all('.u-color-swatch').length >= 3, `${all('.u-color-swatch').length}`);
  check(
    'the swatch is the colour it resolves to',
    all('.u-color-swatch-fill').some((swatch) => /255, 255, 255|#ffffff/.test(swatch.getAttribute('style') || '')),
    all('.u-color-swatch-fill')
      .map((node) => node.getAttribute('style'))
      .join(' | '),
  );
  // A mix of known ingredients is a colour, and the swatch used to be handed
  // the word "transparent" for it — which is a colour, so it painted that: a
  // chequerboard beside a row whose colour is perfectly knowable.
  {
    // Names and values are two columns of the same table, paired by position.
    const swatchFor = (name) => {
      const named = all('.vars-fixed .vars-name-text').find((node) => node.textContent === name);
      const table = named?.closest('.vars-table');
      if (!table) {
        return undefined;
      }
      const at = [...table.querySelectorAll('.vars-fixed .vars-name-text')].findIndex((node) => node.textContent === name);
      const valueRows = table.querySelectorAll('.vars-scroll .vars-row:not(.is-head):not(.vars-section)');
      return valueRows[at]?.querySelector('.u-color-swatch-fill') ?? undefined;
    };
    const fill = swatchFor('tint-100');
    const painted = fill?.getAttribute('style') || '';
    check('a colour written as a mix gets a swatch', !!fill, rowNames().join('|'));
    check('and the swatch is the mix, not a chequerboard', /color-mix\(/.test(painted) && !/transparent/.test(painted), painted);
    check(
      // Whichever way the engine spells it back: what matters is that the
      // variable is no longer a name the panel's own document has never heard
      // of, which is what made it paint nothing.
      'with the variable it mixes already substituted',
      /#c6fb50|198,\s*251,\s*80/i.test(painted),
      painted,
    );
  }

  check(
    'the swatch is beside the field, not inside it',
    all('.var-cell').every((cell) => !cell.querySelector('input .u-color-swatch')),
  );
  check('a value is a field, not a button', all('input.var-input').length > 0 && all('.var-token').length === 0, `${all('input.var-input').length} fields`);
  check(
    'a colour row carries the colour glyph',
    all('.vars-name svg').some((node) => node.parentElement.getAttribute('data-tooltip') === 'Colour'),
    all('.vars-name svg')
      .map((node) => node.parentElement.getAttribute('data-tooltip'))
      .join('|'),
  );
  check(
    'a unitless number carries the number glyph',
    all('.vars-name svg').some((node) => node.parentElement.getAttribute('data-tooltip') === 'Number'),
    all('.vars-name svg')
      .map((node) => node.parentElement.getAttribute('data-tooltip'))
      .join('|'),
  );

  const headingTable = all('.vars-table').find((table) => table.textContent.includes('Heading styles'));
  check('a family becomes a table', !!headingTable);
  check('with a column per heading', headingTable && /h1/.test(headingTable.textContent) && /h2/.test(headingTable.textContent));
  check(
    'and the shared properties as rows',
    headingTable && ['value', 'line-height', 'margin-top'].every((property) => headingTable.textContent.includes(property)),
    headingTable?.textContent,
  );

  // --- fluid values a reader cannot enlarge ---------------------------------
  {
    const badgeFor = (name) => {
      const row = all('.vars-fixed .vars-name-text').findIndex((node) => node.textContent === name);
      if (row < 0) {
        return undefined;
      }
      const table = all('.vars-fixed .vars-name-text')[row].closest('.vars-table');
      const at = [...table.querySelectorAll('.vars-fixed .vars-name-text')].findIndex((node) => node.textContent === name);
      const valueRows = table.querySelectorAll('.vars-scroll .vars-row:not(.is-head):not(.vars-section)');
      return valueRows[at]?.querySelector('.fluid-badge') ?? undefined;
    };

    const steep = badgeFor('too-steep');
    check('a scale steeper than 2.5x is flagged', !!steep, 'no badge');
    check('as an error', steep?.classList.contains('is-error'), steep?.className);
    check(
      'saying what is wrong, in the words the rule uses',
      /does not reach 2x of its original size at a 500% zoom/i.test(steep?.getAttribute('aria-label') || ''),
      steep?.getAttribute('aria-label'),
    );
    // The message is drawn on the document, not inside the scrolling column
    // that would crop it.
    await act(async () => {
      // React synthesises enter/leave from the bubbling pair, so that is what a
      // pointer arriving actually looks like to it.
      steep.dispatchEvent(new dom.window.MouseEvent('mouseover', { bubbles: true }));
      await settle(20);
    });
    const tip = { textContent: toastMessages() };
    check('and showing it outside the scroller', !!tip, 'the message is inside the column');
    check('with the whole message in it', /reduce difference between max and min variable size/i.test(tip?.textContent || ''), tip?.textContent);
    check('and a way to read why', toastNotices()[0]?.recovery?.[0]?.label === 'Read why');
    await act(async () => {
      steep.dispatchEvent(
        new dom.window.MouseEvent('mouseout', {
          bubbles: true,
          relatedTarget: dom.window.document.body,
        }),
      );
      await settle(20);
    });
    check('it goes away again', !dom.window.document.querySelector('body > .fluid-tip'));
    check(
      'and linking to why',
      hostsIn(steep?.getAttribute('href') ?? '').some((host) => host === 'www.smashingmagazine.com'),
      steep?.getAttribute('href'),
    );

    const flat = badgeFor('no-rem');
    check('a value with no rem part is flagged', !!flat);
    check('as a warning', flat?.classList.contains('is-warning'), flat?.className);
    check('with its own words', /shrinks when increasing zoom/i.test(flat?.getAttribute('aria-label') || ''), flat?.getAttribute('aria-label'));
    check('shown on focus too, not only hover', typeof flat?.onfocus !== 'undefined');
    check('and reachable from the keyboard', flat?.getAttribute('tabindex') === '0');

    check('a value that passes gets nothing', !badgeFor('fine'));
    check('and neither does a plain value', !badgeFor('light-100'));

    // Typing into a variable the clamp references re-checks it on the
    // keystroke, without saving anything.
    const table = all('.vars-fixed .vars-name-text')
      .find((node) => node.textContent === 'too-steep')
      .closest('.vars-table');
    const minInput = [...table.querySelectorAll('input.var-input')].find((node) => node.value === '16');
    check('the value it depends on is in the same table', !!minInput, 'no field holding the minimum');

    // Typed where it is actually typed: the rich field over the input. It
    // commits on blur, so a badge watching the value only moves with the
    // keystroke if the field says what it holds as it holds it.
    const rich = minInput.closest('.var-cell').querySelector('.embed-editor_varconnect-editor');
    check('the field being typed into is the rich one', !!rich, 'no editor over the input');

    const before = fs.readFileSync(file, 'utf8');
    const type = async (text) =>
      act(async () => {
        rich.textContent = text;
        rich.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
        await settle(30);
      });

    await type('40');
    check('raising it clears the error as it is typed', !badgeFor('too-steep'), 'the badge is still there');
    check('and nothing has been written yet', fs.readFileSync(file, 'utf8') === before);

    await type('16');
    check('typing it back brings the error back', !!badgeFor('too-steep'));
  }

  // --- a value too long for its column opens in the bigger editor ------------
  {
    // Long values are usually full of references, and a value with a reference
    // is drawn by the token editor with the real input hidden behind it. Wait
    // for that to happen, so the press lands where it lands in the app.
    await act(async () => settle(400));
    // The one built out of variables — the fixture has other clamps now, and
    // this case is about the chips inside a long value.
    const long = all('input.var-input').find((node) => node.value.includes('var(--h1-min)'));
    check(
      'the long value is in the sheet',
      !!long,
      all('input.var-input')
        .map((node) => node.value)
        .join(' | '),
    );
    const cell = long.closest('.var-cell');
    check('and it is drawn as a chip, with the field behind it', !!cell.querySelector('[data-chip]'), cell.innerHTML.slice(0, 200));
    check('nothing is open yet', !dom.window.document.querySelector('.var-custom'));

    // Pressing the CHIP of a value too long to read opens the value, not the
    // variable picker — and only one of them. Cancelling the browser's default
    // is not enough to stop the chip's own handler; the press has to be
    // stopped where it is caught, or both open at once and fight for the space.
    await act(async () => {
      cell.querySelector('[data-chip]').dispatchEvent(new dom.window.MouseEvent('mousedown', { bubbles: true, cancelable: true }));
      await settle(40);
    });
    check('pressing its chip opens the value', !!dom.window.document.querySelector('.var-custom'));
    check('and not the variable picker as well', !dom.window.document.querySelector('.embed-editor_varpicker'));
    await act(async () => {
      dom.window.document.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      await settle(40);
    });
    check('closed again', !dom.window.document.querySelector('.var-custom'));
    await act(async () => {
      // Pressing on the token editor, which is what is actually under the
      // pointer — not the hidden input.
      const editor = cell.querySelector('.embed-editor_varconnect-editor') || long;
      editor.dispatchEvent(new dom.window.MouseEvent('mousedown', { bubbles: true }));
      await settle(40);
    });
    const box = dom.window.document.querySelector('.var-custom');
    check('pressing it opens the custom value editor', !!box);
    check('titled as such', box?.textContent.includes('Custom value'));
    check('naming the variable', box?.textContent.includes('--h1'), box?.textContent);
    const area = box?.querySelector('.var-custom-input');
    check('with the whole value in it', area?.value === long.value, area?.value);
    // Every variable in the expression is a chip, not just the first one.
    await act(async () => settle(300));
    const chips = [...box.querySelectorAll('[data-chip]')];
    check('every reference in it is a chip', chips.length === 3, `${chips.length} chips`);
    check(
      'each named after the variable it stands for',
      chips.map((chip) => chip.textContent.trim()).join(',') === 'h1-min,h1-min,h1-max',
      chips.map((chip) => chip.textContent.trim()).join(','),
    );
    check(
      'and each remembers its own',
      chips.map((chip) => chip.dataset.binding).join(',') === 'var(--h1-min),var(--h1-min),var(--h1-max)',
      chips.map((chip) => chip.dataset.binding).join(','),
    );

    // Editing there writes the file, the same as editing in place.
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(dom.window.HTMLTextAreaElement.prototype, 'value').set;
      setter.call(area, 'clamp(2rem, 5vw, 5rem)');
      area.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
      area.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      await settle(80);
    });
    check('Enter saves it', fs.readFileSync(file, 'utf8').includes('--h1: clamp(2rem, 5vw, 5rem);'), fs.readFileSync(file, 'utf8').slice(200, 420));
    check('and closes the editor', !dom.window.document.querySelector('.var-custom'));

    // "=" opens it on any field, however short the value.
    const short = all('input.var-input').find((node) => node.value === '1');
    await act(async () => {
      short.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: '=', bubbles: true }));
      await settle(40);
    });
    check('pressing = opens it on a short value too', !!dom.window.document.querySelector('.var-custom'));
    // Opened to be edited, so the caret is already in it — and in the field
    // that is actually visible, not the input behind it.
    const opened = dom.window.document.querySelector('.var-custom');
    // The focus is set a tick after the box mounts (see CustomValue), so let
    // that tick happen before asking where it went.
    await act(async () => settle(40));
    check('and it arrives focused', opened?.contains(dom.window.document.activeElement), dom.window.document.activeElement?.className);
    check(
      'in the field, not the value carrier behind it',
      dom.window.document.activeElement?.classList.contains('embed-editor_varconnect-editor'),
      dom.window.document.activeElement?.className,
    );

    // Nothing behind it moves while it is open: the box is anchored to the cell
    // it came from, and a panel scrolling underneath would slide that cell away.
    {
      const outside = new dom.window.WheelEvent('wheel', {
        bubbles: true,
        cancelable: true,
        deltaY: 120,
      });
      find('.vars-body').dispatchEvent(outside);
      check('a scroll behind the box is refused', outside.defaultPrevented);
      const inside = new dom.window.WheelEvent('wheel', {
        bubbles: true,
        cancelable: true,
        deltaY: 120,
      });
      dom.window.document.querySelector('.var-custom .embed-editor_varconnect-editor').dispatchEvent(inside);
      check('and a scroll inside it is not', !inside.defaultPrevented);
    }

    // Opening another closes this one — one box at a time, whichever cell it
    // belongs to.
    {
      const other = all('.var-cell')
        .filter((cell) => cell.querySelector('.embed-editor_varconnect-editor'))
        .pop();
      await act(async () => {
        other.querySelector('.embed-editor_varconnect-editor').dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: '=', bubbles: true }));
        await settle(60);
      });
      check(
        'opening another leaves only one open',
        dom.window.document.querySelectorAll('.var-custom').length === 1,
        `${dom.window.document.querySelectorAll('.var-custom').length} boxes`,
      );
      await act(async () => {
        dom.window.document.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        await settle(40);
      });
    }
    await act(async () => {
      dom.window.document.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      await settle(40);
    });
    check('and Escape closes it without writing', !dom.window.document.querySelector('.var-custom'));
    check('leaving the value alone', fs.readFileSync(file, 'utf8').includes('--h1-line-height: 1;'));

    // What decides is whether the value FITS, not how many characters it has.
    // A value drawn with a chip in it runs wider than its own text, so counting
    // characters called cells readable when they were showing half an
    // expression. Layout is the authority wherever there is layout to read.
    const editing = all('.var-cell').find((cell) => cell.querySelector('.embed-editor_varconnect-editor'));
    const field = editing?.querySelector('.embed-editor_varconnect-editor');
    check('the cells are fields that can be measured', !!field);
    if (field) {
      // `jsdom` lays nothing out, so the widths are staged by hand — the reading
      // a browser gives for a value overflowing its column.
      Object.defineProperty(field, 'clientWidth', { value: 120, configurable: true });
      Object.defineProperty(field, 'scrollWidth', { value: 260, configurable: true });
      await act(async () => {
        field.dispatchEvent(new dom.window.MouseEvent('mousedown', { bubbles: true }));
        await settle(40);
      });
      check('a value wider than its field opens, however short its text', !!dom.window.document.querySelector('.var-custom'));
      await act(async () => {
        dom.window.document.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        await settle(40);
      });
      // And the reverse: one that fits is edited where it is.
      Object.defineProperty(field, 'scrollWidth', { value: 100, configurable: true });
      await act(async () => {
        field.dispatchEvent(new dom.window.MouseEvent('mousedown', { bubbles: true }));
        await settle(40);
      });
      check('a value that fits is edited in place', !dom.window.document.querySelector('.var-custom'));
    }
  }

  // --- focus belongs to the field you can see -------------------------------
  {
    // The rich field tells the input's own handlers when it takes focus, and
    // one of those selects the input's text — which focuses the input. That put
    // the caret in the hidden element behind every cell: the value looked
    // clickable and nothing typed into it.
    const cell = all('.var-cell').find((cell) => cell.querySelector('.embed-editor_varconnect-editor'));
    const editor = cell?.querySelector('.embed-editor_varconnect-editor');
    check('a cell is a rich field', !!editor);
    await act(async () => {
      editor.focus();
      await settle(40);
    });
    check('focusing it leaves the focus there', dom.window.document.activeElement === editor, dom.window.document.activeElement?.className);
  }

  // --- an easing value opens the curve editor --------------------------------
  {
    // A timing function is four numbers nobody reads as a curve, so the cell
    // offers the same editor the style panel's transitions use. Only for values
    // that ARE curves: a duration next to them is not one, and a `steps()` is a
    // timing function the bezier editor cannot represent.
    // By the value itself: the names are in one stack and the values in the
    // other, and it is the value's own cell that carries the button.
    const cellShowing = (text) => all('.var-cell').find((cell) => cell.textContent.trim() === text) ?? undefined;
    const easeCell = cellShowing('cubic-bezier(0.16, 1, 0.3, 1)');
    check('a curve value offers the editor', !!easeCell?.querySelector('.var-ease'), easeCell?.innerHTML.slice(0, 120));
    check('a keyword curve does too', !!cellShowing('linear')?.querySelector('.var-ease'));
    check('a duration beside it does not', !cellShowing('260ms')?.querySelector('.var-ease'));
    // The glyph is the curve it opens, so two different easings do not draw the
    // same button.
    const glyph = (cell) => cell?.querySelector('.var-ease svg path')?.getAttribute('d');
    check("the button draws the value's curve", !!glyph(easeCell), glyph(easeCell));
    check('and a different curve draws differently', glyph(easeCell) !== glyph(cellShowing('linear')), `${glyph(easeCell)} vs ${glyph(cellShowing('linear'))}`);

    // `jsdom` measures everything as zero; give the sheet a box so the editor has
    // one to be placed over.
    const sheet = find('.vars-view') || container.querySelector('.cms-view');
    sheet.getBoundingClientRect = () => ({
      left: 100,
      top: 0,
      width: 800,
      height: 600,
      right: 900,
      bottom: 600,
      x: 100,
      y: 0,
    });
    await act(async () => {
      easeCell.querySelector('.var-ease').dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }));
      await settle(60);
    });
    const modal = dom.window.document.querySelector('.embed-editor_ease-modal');
    check('pressing it opens the editor', !!modal);
    // Over the sheet it was opened from, not the panel beside it.
    check('placed over the sheet', modal?.classList.contains('is-framed'), modal?.className);
    // A dialog centred in the sheet's box (left 100, width 800), not the whole
    // width of it: 480 wide, so (800 - 480) / 2 = 160 in from the sheet's edge.
    check('sized as a dialog', modal?.style.width === '480px', `${modal?.style.left} / ${modal?.style.width}`);
    check('centred over the sheet it came from', modal?.style.left === '260px', `${modal?.style.left} / ${modal?.style.width}`);
    // …but never past the window. A box measured wider than the viewport (or
    // measured mid-layout) must not put the editor off-screen, or take the
    // app's own panels with it.
    check(
      'and never wider than the window',
      Number.parseFloat(modal.style.width) + Number.parseFloat(modal.style.left) <= dom.window.innerWidth,
      `${modal.style.left} + ${modal.style.width} in ${dom.window.innerWidth}px`,
    );
    check('on this value', modal?.textContent.includes('cubic-bezier(0.16, 1, 0.3, 1)'), modal?.textContent.slice(0, 200));
    check('naming the curve it recognises', modal?.textContent.includes('Ease Out Expo'), modal?.textContent.slice(0, 120));

    // The value under the curve is the sheet's own code field: editable, and
    // coloured. Typing a curve into it moves the editor and the cell together.
    const valueField = modal?.querySelector('.embed-editor_varconnect-editor');
    check('the value is an editable field', !!valueField, modal?.querySelector('.embed-editor_ease-value')?.innerHTML.slice(0, 160));
    check('with the value coloured in it', (valueField?.querySelectorAll('span').length || 0) > 1, valueField?.innerHTML.slice(0, 160));
    await act(async () => {
      // What committing a typed value does — the field hands its text over on
      // Enter, the same as it does on blur.
      valueField.textContent = 'ease-in-out';
      valueField.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
      valueField.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      await settle(80);
    });
    check('typing a curve moves the editor to it', modal?.textContent.includes('Ease In Out'), modal?.textContent.slice(0, 120));

    // A preset moves the value in the field, and the file is written once —
    // when the editor closes, not per frame of a drag.
    const before = fs.readFileSync(file, 'utf8');
    const preset = [...modal.querySelectorAll('button')].find((button) => (button.getAttribute('data-tooltip') || '') === 'Ease In Back');
    check('the presets are there', !!preset, [...modal.querySelectorAll('button')].map((button) => button.getAttribute('data-tooltip')).join('|'));
    await act(async () => {
      preset.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }));
      await settle(60);
    });
    check('picking one leaves the file alone for now', fs.readFileSync(file, 'utf8') === before);
    await act(async () => {
      dom.window.document.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      await settle(80);
    });
    check(
      'closing it writes the new curve',
      /--ease-out-expo: cubic-bezier\(0\.36, 0, 0\.66, -0\.56\)/.test(fs.readFileSync(file, 'utf8')),
      fs.readFileSync(file, 'utf8').slice(0, 300),
    );
    check('and the editor is gone', !dom.window.document.querySelector('.embed-editor_ease-modal'));

    // A box bigger than the window: the modal comes back inside it rather than
    // hanging off the edge.
    sheet.getBoundingClientRect = () => ({
      left: 900,
      top: 0,
      width: 1600,
      height: 600,
      right: 2500,
      bottom: 600,
      x: 900,
      y: 0,
    });
    await act(async () => {
      cellShowing('linear')
        ?.querySelector('.var-ease')
        .dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }));
      await settle(60);
    });
    {
      const box = dom.window.document.querySelector('.embed-editor_ease-modal');
      const left = Number.parseFloat(box.style.left);
      const width = Number.parseFloat(box.style.width);
      check(
        'an oversized box is brought back inside the window',
        left >= 0 && left + width <= dom.window.innerWidth,
        `${left} + ${width} in ${dom.window.innerWidth}px`,
      );
    }
    await act(async () => {
      dom.window.document.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      await settle(60);
    });

    // One curve at a time: the icon of another opens that one and closes this.
    await act(async () => {
      cellShowing('cubic-bezier(0.36, 0, 0.66, -0.56)')
        ?.querySelector('.var-ease')
        .dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }));
      await settle(60);
    });
    await act(async () => {
      cellShowing('linear')
        ?.querySelector('.var-ease')
        .dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }));
      await settle(60);
    });
    check(
      'opening another curve leaves only one open',
      dom.window.document.querySelectorAll('.embed-editor_ease-modal').length === 1,
      `${dom.window.document.querySelectorAll('.embed-editor_ease-modal').length} editors`,
    );
    check(
      'and it is the one just opened',
      dom.window.document.querySelector('.embed-editor_ease-modal')?.textContent.includes('Linear'),
      dom.window.document.querySelector('.embed-editor_ease-modal')?.textContent.slice(0, 120),
    );
    await act(async () => {
      dom.window.document.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      await settle(60);
    });
  }

  // --- editing a cell writes the file ---------------------------------------
  {
    const before = fs.readFileSync(file, 'utf8');
    const input = all('input.var-input').find((node) => node.value === '#c6fb50');
    check('the value is in a field, ready to type in', !!input);
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, 'value').set;
      setter.call(input, '#00ff00');
      input.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
      input.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      input.dispatchEvent(new dom.window.FocusEvent('focusout', { bubbles: true }));
      await settle(80);
    });
    const after = fs.readFileSync(file, 'utf8');
    check('the file has the new value', after.includes('--brand-500: #00ff00;'), after.slice(0, 300));
    check('and one line changed', before.split('\n').filter((line, i) => line !== after.split('\n')[i]).length === 1);
    check('nothing was reported to the user', toasts.length === 0, toasts.join());
  }

  // --- dragging a row moves the declaration ---------------------------------
  {
    // Names and values are two stacks; the grip and the gesture are on the
    // name side, so that is the row a drag starts from.
    const rows = all('.vars-fixed .vars-row:not(.is-head):not(.vars-section):not(.vars-add)');
    check('rows are elements, so a row can be hovered as one', rows.length > 3, `${rows.length}`);
    check(
      'each has a grip to drag it by',
      rows.every((row) => row.querySelector('.vars-grip')),
      `${rows.length} rows`,
    );

    // The Swatches section: light-100, dark-900, brand-500. Drag the last one
    // to the top.
    const swatchRows = [...all('.vars-table')]
      .find((table) => table.textContent.includes('Swatches'))
      .querySelectorAll('.vars-fixed .vars-row:not(.is-head):not(.vars-section):not(.vars-add)');
    const grip = swatchRows[2];
    const box = (node, top) => {
      node.getBoundingClientRect = () => ({
        top,
        bottom: top + 24,
        height: 24,
        left: 0,
        right: 300,
        width: 300,
      });
    };
    swatchRows.forEach((node, i) => box(node, 100 + i * 24));

    // Pressing and dragging are separate turns: the hook only starts listening
    // for the move once the press has re-rendered.
    await act(async () => {
      grip.dispatchEvent(new dom.window.MouseEvent('pointerdown', { bubbles: true, button: 0, clientY: 148 }));
      await settle(10);
    });
    await act(async () => {
      // Past the slop threshold first, so it counts as a drag and not a click.
      dom.window.dispatchEvent(new dom.window.MouseEvent('pointermove', { bubbles: true, clientY: 130 }));
      dom.window.dispatchEvent(new dom.window.MouseEvent('pointermove', { bubbles: true, clientY: 104 }));
      await settle(10);
    });
    await act(async () => {
      dom.window.dispatchEvent(new dom.window.MouseEvent('pointerup', { bubbles: true, clientY: 104 }));
      await settle(90);
    });
    const order = fs
      .readFileSync(file, 'utf8')
      .split('\n')
      .filter((line) => /^\s*--(light|dark|brand)/.test(line))
      .map((line) => line.trim().split(':')[0]);
    check('dragging a row to the top moves its line in the file', order[0] === '--brand-500', order.join(' '));
    check('and takes nothing else with it', order.length === 3, order.join(' '));
  }

  // --- dragging a group moves everything under its heading -------------------
  {
    // The value side carries an empty counterpart of each heading, to keep the
    // two stacks in step; the real one is on the name side.
    const heads = all('.vars-fixed .vars-section');
    check(
      'group headings are rows with a grip',
      heads.every((head) => head.querySelector('.vars-grip')),
    );
    // The value side's counterpart has to measure the same as the rows under
    // it, or its rule stops at the edge of the scroller while theirs run the
    // full width of the columns.
    // Each table has its own column count — a matrix brings its own — so the
    // comparison is within a table, not across the sheet.
    const tables = all('.vars-table').filter((table) => table.querySelector('.vars-scroll .vars-section'));
    check(
      'the heading rule runs as wide as the columns do',
      tables.length > 0 &&
        tables.every((table) => {
          const section = table.querySelector('.vars-scroll .vars-section');
          const head = table.querySelector('.vars-scroll .vars-row.is-head');
          return !head || section.style.gridTemplateColumns === head.style.gridTemplateColumns;
        }),
      tables
        .map((table) => {
          const sectionColumns = table.querySelector('.vars-scroll .vars-section')?.style.gridTemplateColumns;
          const headColumns = table.querySelector('.vars-scroll .vars-row.is-head')?.style.gridTemplateColumns;
          return `${sectionColumns} vs ${headColumns}`;
        })
        .join(' | '),
    );
    check(
      'and their text starts where the variable names do',
      heads.every((head) => head.querySelector('.vars-section-text')),
      heads.map((head) => head.textContent).join('|'),
    );
  }

  // --- adding a variable to a group ------------------------------------------
  {
    const swatchTable = all('.vars-table').find((table) => table.textContent.includes('Swatches'));
    const addRow = swatchTable.querySelector('.vars-fixed .vars-add');
    check('every group ends with a way to add one', !!addRow, swatchTable.innerHTML.slice(-200));
    check('and it reads as a row', addRow.classList.contains('vars-row'));
    check('the value side needs no add-variable row', !swatchTable.querySelector('.vars-scroll .vars-add'), 'adding a variable is a label-side action');
    check(
      'it starts where the names do, not in the middle of the column',
      addRow.querySelector('.vars-add-btn')?.previousElementSibling?.tagName === 'SPAN',
      'the button is not in the name track',
    );

    await act(async () => {
      addRow.querySelector('.vars-add-btn').click();
      await settle(30);
    });
    const input = swatchTable.querySelector('.vars-add-field input');
    check('clicking it asks for a name', !!input);

    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, 'value').set;
      setter.call(input, 'mid-500');
      input.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
      input.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      await settle(80);
    });

    const written = fs.readFileSync(file, 'utf8');
    check('the variable is written', written.includes('--mid-500:'), written.slice(0, 300));
    // Landing in the group means landing directly under that group's last
    // variable, wherever the group itself has ended up.
    const lines = written.split('\n').map((line) => line.trim());
    const at = lines.findIndex((line) => line.startsWith('--mid-500'));
    check('under the group it was added to, not at the end of the rule', /^--(light|dark|brand)/.test(lines[at - 1] || ''), `after: ${lines[at - 1]}`);
    check('and it shows up in the sheet', rowNames().includes('mid-500'), rowNames().join('|'));
    check('with unset as its initial value', written.includes('--mid-500: unset;'), written.slice(0, 300));
    check(
      'the new value field shows unset without the semicolon',
      all('input.var-input').filter((node) => node.value === 'unset').length === 1,
      all('input.var-input')
        .map((node) => node.value)
        .join(' | '),
    );
  }

  // --- the theme group: modes as columns ------------------------------------
  await show(1);
  check('the modes are columns', texts('.vars-head').slice(0, 3).join('|') === 'Name|Theme light|Theme dark', texts('.vars-head').join('|'));
  check('and the heading is written once, not per section', texts('.vars-head').filter((text) => text === 'Name').length === 1, texts('.vars-head').join('|'));
  check('a name is one row across them', rowNames().includes('background'), rowNames().join('|'));
  check(
    'each mode has its own value',
    all('input.var-input').filter((node) => /light-100|dark-900/.test(node.value)).length >= 2,
    all('input.var-input')
      .map((node) => node.value)
      .join(' | '),
  );
  check('a shared prefix becomes a section', texts('.vars-section').includes('selection'), texts('.vars-section').join());
  // The chip is the style panel's control, rendered inside the field.
  await settle(400);
  check(
    'a reference becomes a purple chip inside the field',
    all('.embed-editor_varconnect-token').length > 0,
    container.querySelector('.embed-editor_varconnect')?.outerHTML?.slice(0, 300),
  );
  check(
    'the chip is named after the variable it points at',
    all('.embed-editor_varconnect-token-name').some((node) => node.textContent === 'light-100'),
    all('.embed-editor_varconnect-token-name')
      .map((node) => node.textContent)
      .join('|'),
  );

  // --- search ---------------------------------------------------------------
  await act(async () => {
    const search = find('.vars-search');
    const setter = Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, 'value').set;
    setter.call(search, 'selection');
    search.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
    await settle(30);
  });
  check('search narrows to matching rows', rowNames().join('|') === 'background|text', rowNames().join('|'));

  // --- renaming -------------------------------------------------------------
  //
  // A name in this sheet is a name in the file, and the file is what other rules
  // read. So renaming one here is renaming it everywhere — and what these check
  // is the whole way through: the click that turns a label into a field, and the
  // file afterwards.
  // The search above is still narrowing the sheet; renaming needs all of it.
  await act(async () => {
    const search = find('.vars-search');
    const setter = Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, 'value').set;
    setter.call(search, '');
    search.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
    await settle(30);
  });
  await show(0);
  const clickName = async (label) => {
    const button = all('.vars-name .vars-rename').find((button) => button.textContent === label);
    if (!button) {
      return undefined;
    }
    await act(async () => {
      button.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }));
      await settle(20);
    });
    return find('.vars-name .vars-rename-input');
  };
  const typeInto = async (input, text, key = 'Enter') => {
    // A missing field is a failure to report, not a crash to read a stack from:
    // every check after it would otherwise be lost.
    if (!input) {
      check(`there is a field to type "${text}" into`, false);
      return;
    }
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, 'value').set;
      setter.call(input, text);
      input.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
      input.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
      await settle(60);
    });
  };

  {
    const field = await clickName('line-height');
    check('clicking a name opens a field', !!field, container.innerHTML.includes('vars-rename-input') ? 'somewhere else' : 'no field');
    check('with the name in it', field?.value === 'line-height', field?.value);

    await typeInto(field, 'leading');
    const css = fs.readFileSync(file, 'utf8');
    check('the file takes the new name', css.includes('--h1-leading: 1;'), css.match(/--h1-[a-z-]+: 1;/)?.[0]);
    check('every column of the row is renamed', css.includes('--h2-leading: 1.1;'), css.match(/--h2-[a-z-]+: 1.1;/)?.[0]);
    check('and the sheet shows it', rowNames().includes('leading'), rowNames().join('|'));
    check('the old name is gone', !css.includes('--h1-line-height'), css);
  }

  {
    // A name that is already taken: refused, said so, and nothing written.
    const before = fs.readFileSync(file, 'utf8');
    const field = await clickName('margin-top');
    await typeInto(field, 'leading');
    check(
      'a name already in use is refused',
      toasts.some((toast) => /already exists/i.test(toast)),
      toasts.join('|'),
    );
    check('and the file is untouched', fs.readFileSync(file, 'utf8') === before);
    check('and the sheet still shows the old name', rowNames().includes('margin-top'), rowNames().join('|'));
  }

  {
    // Escape leaves everything as it was.
    const before = fs.readFileSync(file, 'utf8');
    const field = await clickName('leading');
    await typeInto(field, 'nope', 'Escape');
    check('escape closes the field', !find('.vars-name .vars-rename-input'));
    check('and renames nothing', fs.readFileSync(file, 'utf8') === before);
  }

  {
    // The heading's menu: the two things that are not renaming. A heading is a
    // line between runs of variables, so one of them splits a group and the
    // other joins it back.
    const openMenu = async (title) => {
      const head = all('.vars-section').find((head) => head.textContent.includes(title));
      const dots = head?.querySelector('.vars-section-menu');
      if (!dots) {
        return undefined;
      }
      await act(async () => {
        dots.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }));
        await settle(20);
      });
      return [...dom.window.document.querySelectorAll('.more-menu-item')];
    };
    // A missing menu or field is a failure to report rather than a stack to read:
    // the checks after it are worth more than the crash.
    const clickItem = async (items, at, what) => {
      if (!items?.[at]) {
        check(`the menu offers ${what}`, false, JSON.stringify(items?.map((i) => i.textContent)));
        return false;
      }
      await act(async () => {
        items[at].dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }));
        await settle(80);
      });
      return true;
    };
    const items = await openMenu('Heading styles');
    check('a heading has a menu', !!items, container.innerHTML.includes('vars-section-menu') ? 'no menu opened' : 'no button');
    check(
      'offering rename, duplicate and delete',
      items?.map((i) => i.textContent.trim()).join('|') === 'Rename|Duplicate|Delete',
      items?.map((i) => i.textContent.trim()).join('|'),
    );

    // Rename opens the same field clicking the name does.
    await clickItem(items, 0, 'rename');
    const field = find('.vars-section .vars-rename-input');
    check('rename opens the heading field', field?.value === 'Heading styles', field?.value);
    if (field) {
      await act(async () => {
        field.dispatchEvent(
          new dom.window.KeyboardEvent('keydown', {
            key: 'Escape',
            bubbles: true,
            cancelable: true,
          }),
        );
        await settle(20);
      });
    }

    // Duplicate: a second heading, with the run's last variable under it.
    const headings = () => all('.vars-fixed .vars-section').map((head) => head.textContent.trim());
    const before = headings().length;
    const dupItems = await openMenu('Swatches');
    await clickItem(dupItems, 1, 'duplicate');
    const css = fs.readFileSync(file, 'utf8');
    check('duplicate writes another heading', css.includes('/* Swatches copy */'), css.slice(0, 300));
    check('and the sheet grows a group', headings().length === before + 1, `${before} → ${headings().length}: ${headings().join('|')}`);
    check('named after the one it came from', headings().includes('Swatches copy'), headings().join('|'));
    // Above the group it came from, and empty: its variables are the ones you
    // put in it, not a copy of somebody else's.
    check('sitting above that group', headings().indexOf('Swatches copy') === headings().indexOf('Swatches') - 1, headings().join('|'));
    const newTable = all('.vars-table').find((table) => table.textContent.includes('Swatches copy'));
    check('with no variables in it', newTable?.querySelectorAll('.vars-name').length === 0, `${newTable?.querySelectorAll('.vars-name').length} rows`);
    check('but a way to add one', !!newTable?.querySelector('.vars-add-btn'), newTable?.textContent?.slice(0, 60));
    const originalTable = all('.vars-table').find((table) => table !== newTable && table.textContent.includes('Swatches'));
    check(
      'and the group it came from keeps its own',
      (originalTable?.querySelectorAll('.vars-name').length ?? 0) > 0,
      `${originalTable?.querySelectorAll('.vars-name').length} ` + `rows in ${originalTable?.textContent?.slice(0, 40)}`,
    );

    // Delete: the comment goes, its variables stay.
    const delItems = await openMenu('Swatches copy');
    await clickItem(delItems, 2, 'delete');
    const after = fs.readFileSync(file, 'utf8');
    check('delete takes the comment away', !after.includes('/* Swatches copy */'), after.slice(0, 300));
    check('and leaves the variables alone', after.includes('--light-100: #ffffff'), after.slice(0, 600));
    check('the sheet is back to what it was', headings().length === before, `${headings().join('|')} vs ${before}`);
  }

  {
    // Undo, for the group operations.
    //
    // None of this goes through the page model — it rewrites the stylesheet —
    // so unless the sheet hands the app a way back, ⌘Z steps over it to the last
    // layout change and the group is simply gone. What the app is handed is
    // checked by running it.
    const openMenu = async (title) => {
      const head = all('.vars-section').find((head) => head.textContent.includes(title));
      const dots = head?.querySelector('.vars-section-menu');
      if (!dots) {
        return undefined;
      }
      await act(async () => {
        dots.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }));
        await settle(20);
      });
      return [...dom.window.document.querySelectorAll('.more-menu-item')];
    };

    const was = fs.readFileSync(file, 'utf8');
    const before = commands.length;
    const items = await openMenu('Curves');
    check('the group menu has rows in it', items?.length >= 3, `${items?.length ?? 0} rows`);
    if (items?.length >= 3) {
      await act(async () => {
        items[2].dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }));
        await settle(80);
      });
    }
    check('deleting a group is recorded', commands.length === before + 1, `${commands.length - before} commands`);
    check('and it says what it was', /group/i.test(commands[commands.length - 1]?.label || ''), commands[commands.length - 1]?.label);
    check('the heading is gone', !fs.readFileSync(file, 'utf8').includes('/* Curves */'), fs.readFileSync(file, 'utf8').slice(0, 200));

    await act(async () => {
      await commands[commands.length - 1].undo();
      await settle(60);
    });
    check('undo brings the group back', fs.readFileSync(file, 'utf8') === was, fs.readFileSync(file, 'utf8').slice(0, 300));
    check('and the sheet shows it again', texts('.vars-section').includes('Curves'), texts('.vars-section').join('|'));

    await act(async () => {
      await commands[commands.length - 1].redo();
      await settle(60);
    });
    check('redo takes it away again', !fs.readFileSync(file, 'utf8').includes('/* Curves */'), fs.readFileSync(file, 'utf8').slice(0, 200));
    await act(async () => {
      await commands[commands.length - 1].undo();
      await settle(60);
    });
    check('and undo puts it back once more', fs.readFileSync(file, 'utf8') === was);

    // --- the edits that had no undo at all -----------------------------------
    //
    // Typing a value is the commonest thing anyone does in this panel, and it
    // was the one thing that never reached the stack: ⌘Z in the variables sheet
    // did nothing, whatever you had just changed.
    {
      const valueBefore = commands.length;
      const wasFile = fs.readFileSync(file, 'utf8');
      const cell = all('.var-cell').find((cell) => cell.querySelector('input.var-input')?.value === 'linear');
      const rich = cell?.querySelector('.embed-editor_varconnect-editor');
      if (!rich) {
        check('there is a value field to type into', false, 'no rich editor over a value');
      } else {
        await act(async () => {
          rich.textContent = 'ease-in';
          rich.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
          await settle(20);
          rich.dispatchEvent(new dom.window.FocusEvent('focusout', { bubbles: true }));
          await settle(80);
        });
        check('the value is written', fs.readFileSync(file, 'utf8').includes('ease-in'), fs.readFileSync(file, 'utf8').slice(0, 200));
        check('and editing a value is recorded', commands.length > valueBefore, `${commands.length - valueBefore} commands`);
        await act(async () => {
          await commands[commands.length - 1].undo();
          await settle(60);
        });
        check('undo puts the old value back', fs.readFileSync(file, 'utf8') === wasFile, fs.readFileSync(file, 'utf8').slice(0, 200));
        await act(async () => {
          await commands[commands.length - 1].redo();
          await settle(60);
        });
        check('and redo writes it again', fs.readFileSync(file, 'utf8').includes('ease-in'));
        await act(async () => {
          await commands[commands.length - 1].undo();
          await settle(60);
        });
      }
    }

    // Adding a variable, which was the other silent one.
    {
      const addBefore = commands.length;
      const wasFile = fs.readFileSync(file, 'utf8');
      // The row is a button until it is pressed, and a field after that.
      const adder = all('.vars-add-btn')[0];
      if (adder) {
        await act(async () => {
          adder.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }));
          await settle(20);
        });
        await typeInto(find('.vars-add-field input'), 'extra');
        check('adding a variable is recorded', commands.length > addBefore, `${commands.length - addBefore} commands`);
        const added = fs.readFileSync(file, 'utf8');
        check('the recorded variable starts unset', /--[\w-]*extra: unset;/.test(added), added.slice(0, 300));
        await act(async () => {
          await commands[commands.length - 1].undo();
          await settle(60);
        });
        check('and undo takes it out again', fs.readFileSync(file, 'utf8') === wasFile, fs.readFileSync(file, 'utf8').slice(0, 300));
        await act(async () => {
          await commands[commands.length - 1].redo();
          await settle(60);
        });
        check('redo restores the variable with its unset value', fs.readFileSync(file, 'utf8') === added);
        await act(async () => {
          await commands[commands.length - 1].undo();
          await settle(60);
        });
      } else {
        check('there is a way to add a variable', false, 'no add row on the sheet');
      }
    }

    // A rename reaches files this one does not, so its inverse is the rename
    // backwards rather than a file put back.
    const renameBefore = commands.length;
    const field = await clickName('margin-top');
    await typeInto(field, 'gap');
    check('renaming is recorded too', commands.length === renameBefore + 1, `${commands.length - renameBefore}`);
    check('the file has the new name', fs.readFileSync(file, 'utf8').includes('--h1-gap'), fs.readFileSync(file, 'utf8').slice(0, 400));
    await act(async () => {
      await commands[commands.length - 1].undo();
      await settle(60);
    });
    const undone = fs.readFileSync(file, 'utf8');
    check('undoing a rename puts the old name back', undone.includes('--h1-margin-top') && !undone.includes('--h1-gap'), undone.slice(0, 400));
  }

  {
    // The other kind of heading: a comment above some names. Most of a
    // single-rule file's headings are these, and they were the ones that could
    // not be clicked — the check that sent me looking was the user's, not mine.
    const heading = all('.vars-section .vars-rename').find((button) => button.textContent === 'Swatches');
    check('a comment heading can be clicked too', !!heading, texts('.vars-section').join('|'));
    if (heading) {
      await act(async () => {
        heading.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }));
        await settle(20);
      });
      const field = find('.vars-section .vars-rename-input');
      check('it opens with the heading in it', field?.value === 'Swatches', field?.value);
      await typeInto(field, 'Palette');
      const css = fs.readFileSync(file, 'utf8');
      check('the comment is rewritten', css.includes('/* Palette */'), css.slice(0, 120));
      check('and the names under it are untouched', css.includes('--light-100: #ffffff'), css.slice(0, 200));
      check('the sheet shows the new heading', texts('.vars-section').includes('Palette'), texts('.vars-section').join('|'));
    }
  }

  {
    // A group heading that is a shared prefix renames every member under it.
    await show(1); // the light/dark modes group, whose `selection` names form a section
    const heading = all('.vars-section .vars-rename').find((button) => button.textContent === 'selection');
    check('a prefix heading is renamable', !!heading, texts('.vars-section').join('|'));
    if (heading) {
      await act(async () => {
        heading.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }));
        await settle(20);
      });
      const field = find('.vars-section .vars-rename-input');
      check('the heading opens a field too', !!field, container.innerHTML.slice(0, 120));
      await typeInto(field, 'highlight');
      const css = fs.readFileSync(file, 'utf8');
      check(
        'every member takes the new prefix',
        css.includes('--highlight-background') && css.includes('--highlight-text'),
        css.match(/--(selection|highlight)-\w+/g)?.join('|'),
      );
      check('and none of the old prefix is left', !css.includes('--selection-'), css);
    }
  }

  await show(0);

  // --- dragging a heading ----------------------------------------------------
  //
  // A heading moves on its own: the variables do not travel with it, and the
  // ones that end up below it are the ones it now heads. Last, because it
  // rearranges the file under anything that would follow it.
  await show(0);
  {
    // Whichever headings the sheet has by now — earlier checks have renamed and
    // added some, and this is about what dragging one does, not which one.
    const heads = all('.vars-fixed .vars-section');
    const swatches = heads[0];
    const headings = heads[1];
    const title = swatches?.textContent.trim();
    const firstName = () => (fs.readFileSync(file, 'utf8').match(/--[\w-]+:/) || [''])[0].replace(':', '');
    check('there are headings to drag', !!swatches && !!headings, heads.map((head) => head.textContent.trim()).join('|'));
    if (!swatches || !headings) {
      return;
    }
    // `jsdom` measures nothing, so the two headings are given boxes and the drop
    // lands past everything — the end of the rule.
    const box = (node, top) => {
      node.getBoundingClientRect = () => ({
        top,
        bottom: top + 20,
        height: 20,
        left: 0,
        right: 300,
        width: 300,
      });
    };
    box(swatches, 100);
    box(headings, 200);

    const namesBefore = (fs.readFileSync(file, 'utf8').match(/--[\w-]+:/g) || []).join('|');

    await act(async () => {
      swatches.dispatchEvent(new dom.window.MouseEvent('pointerdown', { bubbles: true, button: 0, clientY: 106 }));
      await settle(10);
    });
    await act(async () => {
      dom.window.dispatchEvent(new dom.window.MouseEvent('pointermove', { bubbles: true, clientY: 150 }));
      dom.window.dispatchEvent(new dom.window.MouseEvent('pointermove', { bubbles: true, clientY: 260 }));
      await settle(10);
    });
    await act(async () => {
      dom.window.dispatchEvent(new dom.window.MouseEvent('pointerup', { bubbles: true, clientY: 260 }));
      await settle(90);
    });

    const written = fs.readFileSync(file, 'utf8');
    check('dragging a heading moves the heading', written.indexOf(`/* ${title} */`) > written.indexOf(`${firstName()}:`), written.slice(0, 400));
    check('there is still only one of it', (written.match(new RegExp(`\\/\\* ${title} \\*\\/`, 'g')) || []).length === 1, written.slice(0, 400));
    // The whole point: the variables did not travel with it. What changed is
    // which side of the comment they are on.
    check(
      'and every variable stays exactly where it was',
      (written.match(/--[\w-]+:/g) || []).join('|') === namesBefore,
      `${(written.match(/--[\w-]+:/g) || []).slice(0, 6).join('|')} ` + `vs ${namesBefore.split('|').slice(0, 6).join('|')}`,
    );
    check(
      'so the variables it left behind are not in it any more',
      !all('.vars-table')
        .find((table) => table.textContent.includes(title))
        ?.textContent.includes(firstName().replace('--', '')),
      all('.vars-table')
        .find((table) => table.textContent.includes(title))
        ?.textContent.slice(0, 80),
    );
  }

  await act(async () => reactRoot.unmount());
  fs.rmSync(directory, { recursive: true, force: true });

  if (failures.length) {
    console.error(`\nvars-view: ${failures.length} failed, ${checked - failures.length} passed\n`);
    console.error(failures.join('\n') + '\n');
    process.exit(1);
  }
  console.log(`vars-view: ${checked} passed`);
})();
