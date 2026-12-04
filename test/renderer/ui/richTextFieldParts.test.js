// Goal: the pure parts behind a rich text field's Image button, its footer and its code view hold their contracts.
// An asset pick from the pop-up ends the pop-up before the field is answered (a modal dialog makes the field inert, and
// the image was dropped), while a pick from the side panel answers the field first as before. The footer counts words
// that hold a letter or a digit, so a spaced dash is not a word, and leaves out a block shown as its own source. The
// code view hides the line breaks that open and close the content and writes them back byte for byte, and a wrapped
// list item or quote hangs under its words.
// Method: the modules are bundled and run in a JSDOM document; the pick's order is read from what each step sees,
// over valid input and the edges (empty content, content of line breaks alone, Windows line endings).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { buildSync } = require('esbuild');
const { JSDOM } = require('jsdom');
const { ROOT, repoPath } = require('../../helpers/sources.js');

const output = repoPath('node_modules/.stacki-test/rich-text-field-parts.cjs');
fs.mkdirSync(path.dirname(output), { recursive: true });
buildSync({
  stdin: {
    contents: `export { answerAssetPick } from './src/ui/assetPickAnswer';
      export { textCounts, proseCounts } from './src/ui/richTextModel';
      export { codeEdges, withEdges, hangingIndentChars, RAW_CODE_LIMITS } from './src/ui/RawCodeView';`,
    resolveDir: ROOT,
    loader: 'ts',
  },
  outfile: output,
  bundle: true,
  platform: 'node',
  format: 'cjs',
  jsx: 'automatic',
  external: ['react', 'react-dom', 'react/jsx-runtime'],
  loader: { '.css': 'empty' },
  logLevel: 'silent',
});

const dom = new JSDOM('<!doctype html><body></body>');
global.window = dom.window;
global.document = dom.window.document;
const parts = require(output);

test('a pop-up pick is closed before its field is answered; a panel pick answers the field first', () => {
  for (const [presentation, expected] of [
    ['overlay', ['end', 'write:closed']],
    ['panel', ['write:open', 'end']],
    [undefined, ['write:open', 'end']],
  ]) {
    const overlay = document.createElement('div');
    overlay.className = 'asset-pick-overlay';
    document.body.append(overlay);
    const seen = [];
    parts.answerAssetPick(
      presentation === undefined ? {} : { presentation },
      () => {
        seen.push('end');
        overlay.remove();
      },
      () => seen.push(document.querySelector('.asset-pick-overlay') === null ? 'write:closed' : 'write:open'),
    );
    assert.deepEqual(seen, expected, String(presentation));
    overlay.remove();
  }
});

test('a pop-up that is still drawn after its end is a broken invariant, not a silent drop', () => {
  const overlay = document.createElement('div');
  overlay.className = 'asset-pick-overlay';
  document.body.append(overlay);
  let wrote = false;
  assert.throws(
    () =>
      parts.answerAssetPick(
        { presentation: 'overlay' },
        () => {},
        () => (wrote = true),
      ),
    /The pick pop-up is closed before its field is answered/,
  );
  assert.equal(wrote, false, 'the field is not answered under the pop-up');
  overlay.remove();
});

test('words hold a letter or a digit; characters are those that are not space', () => {
  const paragraph = 'Three clinics across the valley — one team that knows you by name · Book a visit … or call 555 0100.';
  assert.deepEqual(parts.textCounts(paragraph), { words: 19, characters: 79 });
  assert.deepEqual(parts.textCounts(''), { words: 0, characters: 0 });
  assert.deepEqual(parts.textCounts('  \n\t '), { words: 0, characters: 0 });
  assert.deepEqual(parts.textCounts('— · …'), { words: 0, characters: 3 });
  assert.deepEqual(parts.textCounts('Café 2026 naïve 東京'), { words: 4, characters: 15 });
  assert.equal(parts.textCounts('walk-in care').words, 2);
});

test('the prose leaves out what is shown as source, and source is never more than the text', () => {
  const whole = parts.textCounts('Intro words here. <Callout type="note"> Inside </Callout>');
  const source = [parts.textCounts('<Callout type="note">'), parts.textCounts('</Callout>')];
  assert.deepEqual(parts.proseCounts(whole, source), { words: 4, characters: 21 });
  assert.deepEqual(parts.proseCounts(whole, []), whole);
  assert.throws(() => parts.proseCounts(parts.textCounts('one'), [parts.textCounts('one two')]), /Source is never more words/);
});

test('the code view hides the line breaks around the content and writes them back as they were', () => {
  const body = '\n## Title\n\nWords\n';
  const edges = parts.codeEdges(body);
  assert.deepEqual(edges, { lead: '\n', core: '## Title\n\nWords', trail: '\n' });
  assert.equal(parts.withEdges('## Title\n\nMore words', edges), '\n## Title\n\nMore words\n');
  assert.equal(parts.withEdges('', edges), '', 'emptied content writes nothing, not its edges');
  assert.deepEqual(parts.codeEdges('\r\n\r\nA\r\nB\r\n'), { lead: '\r\n\r\n', core: 'A\r\nB', trail: '\r\n' });
  assert.deepEqual(parts.codeEdges('No breaks'), { lead: '', core: 'No breaks', trail: '' });
  assert.deepEqual(parts.codeEdges(''), { lead: '', core: '', trail: '' });
  assert.deepEqual(parts.codeEdges('\n\n'), { lead: '\n\n', core: '', trail: '' }, 'line breaks alone are all lead');
  assert.deepEqual(parts.codeEdges('  \nIndented\n'), { lead: '', core: '  \nIndented', trail: '\n' }, 'a line of spaces is content');
  for (const text of ['\n## A\n', 'x', '\r\nA\r\n\r\n', '\n\n\n', '']) {
    const split = parts.codeEdges(text);
    assert.equal(split.lead + split.core + split.trail, text);
    if (split.core !== '') {
      assert.equal(parts.withEdges(split.core, split), text, 'unchanged code writes the content back as it was');
    }
  }
});

test('a wrapped list item, numbered item or quote hangs under its words; other lines do not', () => {
  assert.equal(parts.hangingIndentChars('- Walk-in care'), 2);
  assert.equal(parts.hangingIndentChars('  * Nested item'), 4);
  assert.equal(parts.hangingIndentChars('12. Twelfth'), 4);
  assert.equal(parts.hangingIndentChars('1) First'), 3);
  assert.equal(parts.hangingIndentChars('> A quote'), 2);
  assert.equal(parts.hangingIndentChars('Plain words'), 0);
  assert.equal(parts.hangingIndentChars('-not a list'), 0);
  assert.equal(parts.hangingIndentChars('- '), 0, 'a marker alone has nothing to wrap');
  assert.equal(parts.hangingIndentChars(''), 0);
  assert.equal(parts.hangingIndentChars(`${' '.repeat(40)}- deep`), parts.RAW_CODE_LIMITS.hangCharsMax, 'the hang is bounded');
});
