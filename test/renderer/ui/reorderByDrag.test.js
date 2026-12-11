// Goal: hold the owner's rule that items are reordered by dragging, never by up and down buttons, and that the place a
// dragged item would land is shown by the shared insertion line (src/ui/DropLine.tsx, styles.css `.drop-indicator`)
// between items, never by a change to an item's border, outline, shadow or fill (docs/ui-conventions.md,
// .claude/skills/reorder-by-drag/SKILL.md). Keyboard reordering stays, through the shared grip (ReorderGrip.tsx).
//
// Method: a text scan of every source file under src/, studio/src/ and shared/ (comments stripped) for a move-up or
// move-down control: an identifier like `moveUp`, a string like "Move up", or a message key ending `.moveUp`. The
// English catalog is scanned for a message that reads "Move up" or "Move down". Every stylesheet is scanned for a
// rule whose selector marks a drop target (`drop-before`, `is-drop-target`, `is-before`, `drag-over` and kin) and
// that sets a border, outline, box shadow or background: only the shared line's own rule may draw it. The keyboard
// step of the shared grip is checked directly: arrows move a lifted row a place, Home and End to the ends, Space,
// Enter and Escape put it down, and it asserts its bounds.
const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const { buildSync } = require('esbuild');
const { ROOT, repoPath } = require('../../helpers/sources.js');

const SOURCE_ROOTS = ['src', 'studio/src', 'shared'];
const FILES_MAX = 20_000;
/** Where the shared line's own look lives: the one rule allowed to draw on a drop target's edge. */
const SHARED_LINE_SHEET = 'src/app/styles.css';
/**
 * Targets that take an item INTO them rather than at a place between items, so a fill on the target is the honest
 * mark: no line can stand between two items there. Each names why.
 */
const INTO_TARGETS = new Map([
  ["src/app/styles.css: .rail-btn[data-drop-target='true']", 'A rail item dropped on the Settings button moves into Settings, not between buttons.'],
  [
    'src/features/cms/remoteCms.css: .remote-cms-tile.is-empty.is-dropping',
    'A video file dropped on an empty video field goes into that field; nothing is reordered.',
  ],
]);

// A scanned file as the repository spells it, with `/` on every system: the allowed sheet and the into-targets are
// written that way, and Windows' own `path.relative` would write `src\app\styles.css` and match neither.
function repoRelative(file) {
  return path.relative(ROOT, file).split(path.sep).join('/');
}

function filesUnder(root, pattern) {
  const found = [];
  const pending = [repoPath(root)];
  while (pending.length > 0) {
    assert.ok(found.length < FILES_MAX, 'The scan is bounded');
    const directory = pending.pop();
    if (!fs.existsSync(directory)) {
      continue;
    }
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      const full = path.join(directory, entry.name);
      if (entry.isDirectory()) {
        if (entry.name !== 'node_modules' && entry.name !== 'vendor' && entry.name !== 'dist') {
          pending.push(full);
        }
      } else if (pattern.test(entry.name)) {
        found.push(full);
      }
    }
  }
  return found;
}

// Comments say what code does in words ("rows move up"); only code is held to the rule.
function withoutComments(text) {
  return text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`\\])\/\/[^\n]*/g, '$1');
}

const MOVE_CONTROL = [/\bmove(?:Up|Down)\b/, /['"`][^'"`\n]*\bmove[ -](?:up|down)\b[^'"`\n]*['"`]/i, /\.move(?:Up|Down)['"`]/];

test('no source renders a move-up or move-down control', () => {
  const offenders = [];
  for (const root of SOURCE_ROOTS) {
    for (const file of filesUnder(root, /\.(ts|tsx)$/)) {
      if (file.includes(`${path.sep}messages${path.sep}`)) {
        continue;
      }
      const code = withoutComments(fs.readFileSync(file, 'utf8'));
      for (const pattern of MOVE_CONTROL) {
        const match = code.match(pattern);
        if (match !== null) {
          offenders.push(`${repoRelative(file)}: ${match[0]}`);
        }
      }
    }
  }
  assert.deepEqual(offenders, [], 'Reorder by dragging with the shared grip (ReorderGrip.tsx), never with up and down buttons');
});

test('no message offers Move up or Move down, in any language', () => {
  const offenders = [];
  for (const file of filesUnder('shared/properties/i18n/messages', /\.ts$/)) {
    const text = fs.readFileSync(file, 'utf8');
    for (const match of text.matchAll(/'([\w.]+\.move(?:Up|Down))'\s*:/g)) {
      offenders.push(`${repoRelative(file)}: ${match[1]}`);
    }
    if (file.includes(`${path.sep}en${path.sep}`)) {
      for (const match of text.matchAll(/:\s*'(Move (?:\{\w+\} )?(?:up|down))'/gi)) {
        offenders.push(`${repoRelative(file)}: ${match[1]}`);
      }
    }
  }
  assert.deepEqual(offenders, []);
});

const DROP_MARK = /drop-before|drop-after|is-drop|drop-target|is-before|is-after|drag-over|is-over\b/;
const ITEM_LOOK = /(?:^|;|\s)(border(?:-[a-z-]+)?|outline(?:-[a-z-]+)?|box-shadow|background(?:-color)?)\s*:/;

test("no stylesheet marks a drop by restyling an item: the shared line's rule is the only one", () => {
  const offenders = [];
  for (const root of SOURCE_ROOTS) {
    for (const file of filesUnder(root, /\.css$/)) {
      const css = withoutComments(fs.readFileSync(file, 'utf8'));
      for (const match of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
        const selector = match[1].trim();
        if (!DROP_MARK.test(selector)) {
          continue;
        }
        const look = match[2].match(ITEM_LOOK);
        if (look === null) {
          continue;
        }
        const shared = repoRelative(file) === SHARED_LINE_SHEET && selector.includes('.drop-indicator');
        const into = INTO_TARGETS.has(`${repoRelative(file)}: ${selector}`);
        if (!shared && !into) {
          offenders.push(`${repoRelative(file)}: ${selector.replace(/\s+/g, ' ')} { ${look[1]} }`);
        }
      }
    }
  }
  assert.deepEqual(offenders, [], 'Show a drop with the shared insertion line (DropLine.tsx or the .drop-before / .drop-after mark)');
});

test("the shared mark draws the Navigator's own line", () => {
  const css = fs.readFileSync(repoPath(SHARED_LINE_SHEET), 'utf8');
  const rule = css.match(/\.drop-indicator,\s*\.drop-before::before,\s*\.drop-after::after\s*\{([^}]*)\}/)?.[1] ?? '';
  assert.match(rule, /height:\s*2px;/);
  assert.match(rule, /background:\s*var\(--accent\);/);
  assert.match(rule, /box-shadow:\s*0 0 6px/);
  const hook = fs.readFileSync(repoPath('src/ui/useListReorder.ts'), 'utf8');
  assert.match(hook, /marks\.push\('drop-before'\)/, 'useListReorder marks the row the line is drawn on');
});

const directory = repoPath('node_modules/.stacki-test/reorder-by-drag');
fs.mkdirSync(directory, { recursive: true });
const output = path.join(directory, 'reorder-grip.cjs');
buildSync({
  stdin: { contents: "export { reorderKeyStep } from './src/ui/ReorderGrip';", resolveDir: ROOT, loader: 'ts' },
  outfile: output,
  bundle: true,
  platform: 'node',
  format: 'cjs',
  jsx: 'automatic',
  external: ['react', 'react-dom', 'react/jsx-runtime'],
  loader: { '.css': 'empty' },
  logLevel: 'silent',
});
const { reorderKeyStep } = require(output);

test('the grip moves a lifted row from the keyboard, a place at a time, and puts it down', () => {
  assert.deepEqual(reorderKeyStep('ArrowUp', 2, 4), { kind: 'move', gap: 1 });
  assert.deepEqual(reorderKeyStep('ArrowDown', 1, 4), { kind: 'move', gap: 3 });
  assert.deepEqual(reorderKeyStep('ArrowUp', 0, 4), { kind: 'ignore' }, 'The first row goes no higher');
  assert.deepEqual(reorderKeyStep('ArrowDown', 3, 4), { kind: 'ignore' }, 'The last row goes no lower');
  assert.deepEqual(reorderKeyStep('Home', 2, 4), { kind: 'move', gap: 0 });
  assert.deepEqual(reorderKeyStep('End', 1, 4), { kind: 'move', gap: 4 });
  for (const key of [' ', 'Enter', 'Escape']) {
    assert.deepEqual(reorderKeyStep(key, 1, 4), { kind: 'drop' });
  }
  assert.deepEqual(reorderKeyStep('a', 1, 4), { kind: 'ignore' });
  assert.throws(() => reorderKeyStep('ArrowUp', 4, 4), /reorderKeyStep: the row is one of the list/);
  assert.throws(() => reorderKeyStep('ArrowUp', -1, 4), /reorderKeyStep: the row is one of the list/);
});
