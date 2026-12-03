// Goal: the owner removed every sample-text preview from the app ("The quick brown fox…" boxes in the font card,
// the fallbacks, the variable axes, the "not set up" rows and the Add font window). This guard keeps one from coming
// back: no source file under src/, studio/src/, shared/ or electron/ may hold a pangram, in English or in the
// languages Stacki ships, and the shared sample-text state and its stored preference stay gone. A font NAME drawn in
// its own typeface (a dropdown row, the "Aa" tile) is not a sample sentence and is not matched.
// Method: walk the source folders (bounded), read each TypeScript and CSS file and test it against a list of the
// well-known pangrams and the removed identifiers.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { repoPath } = require('../../helpers/sources.js');

const ROOTS = ['src', 'studio/src', 'shared', 'electron'];
const FILES_MAX = 20_000;
const SOURCE = /\.(ts|tsx|mts|css)$/;
// Pangrams a sample-text box reaches for, in the languages Stacki ships.
const PANGRAMS = [
  /quick brown fox/i,
  /sphinx of black quartz/i,
  /pack my box with five dozen/i,
  /jackdaws love my big sphinx/i,
  /portez ce vieux whisky/i,
  /victor jagt zwölf boxkämpfer/i,
  /el veloz murciélago/i,
  /съешь же ещё этих мягких/i,
  /いろはにほへと/,
  /天地玄黄/,
];
// What the removed previews were made of, checked in the fonts feature (a component preview elsewhere has its own sample props).
const REMOVED = [/fonts\.card\.samplePlaceholder/, /stacki\.fonts\.sample(Text|Size)/, /\bsampleText\b/, /\bSampleLine\b/, /\bPreviewSection\b/];

function sourceFiles() {
  const files = [];
  const pending = ROOTS.map((root) => repoPath(root));
  while (pending.length > 0) {
    const folder = pending.pop();
    if (folder === undefined || !fs.existsSync(folder)) {
      continue;
    }
    for (const entry of fs.readdirSync(folder, { withFileTypes: true })) {
      const full = path.join(folder, entry.name);
      if (entry.isDirectory()) {
        if (entry.name !== 'node_modules' && !entry.name.startsWith('.')) {
          pending.push(full);
        }
      } else if (SOURCE.test(entry.name)) {
        files.push(full);
      }
      assert.ok(files.length <= FILES_MAX, 'the walk is bounded');
    }
  }
  return files;
}

test('no source file holds a sample-text pangram or the removed preview state', () => {
  const files = sourceFiles();
  assert.ok(files.length > 100, 'the walk found the sources');
  const found = [];
  for (const file of files) {
    const text = fs.readFileSync(file, 'utf8');
    const fonts = file.includes(`${path.sep}features${path.sep}fonts${path.sep}`);
    for (const pattern of fonts ? [...PANGRAMS, ...REMOVED] : PANGRAMS) {
      if (pattern.test(text)) {
        found.push(`${path.relative(repoPath('.'), file)}: ${String(pattern)}`);
      }
    }
  }
  assert.deepEqual(found, []);
});

test('the guard catches a pangram when one is there', () => {
  assert.ok(PANGRAMS.some((pattern) => pattern.test('The quick brown fox jumps over the lazy dog')));
  assert.ok(!PANGRAMS.some((pattern) => pattern.test('DM Mono')), 'a font name is not a sample sentence');
});
