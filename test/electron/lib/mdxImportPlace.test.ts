// Goal: a new import in an MDX file joins the imports at the top of the document,
// however many blank lines stand before them, and finding that there are none
// stays quick on a long run of blank lines.
// Method: ordinary documents with the edit each must give, then a run of blank
// lines far longer than a search whose work doubled with each line could finish,
// so such a search times out the suite; no duration is measured.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mdxImport } from '#dist/electron/lib/codeIntel/components.js';

const NEW_IMPORT = "import New from './New.astro';";
const edit = (text: string) => mdxImport(text, () => NEW_IMPORT);

test('a new import follows the imports at the top', () => {
  const first = "import A from './A.astro';";
  for (const lead of ['', '\n', '\n\n\n', '  \n\t\n', '\r\n\r\n']) {
    const text = `${lead}${first}\n\n# Title\n`;
    const at = lead.length + first.length;
    assert.deepEqual(edit(text), { from: at, to: at, insert: `\n${NEW_IMPORT}` }, JSON.stringify(lead));
  }
});

test('a document with no imports gets one at its start', () => {
  for (const text of ['# Title\n', '\n\n# Title\n', '  import A\n', "# Title\n\nimport A from './A.astro';\n"]) {
    assert.deepEqual(edit(text), { from: 0, to: 0, insert: `${NEW_IMPORT}\n\n` }, JSON.stringify(text));
  }
});

test('a long run of blank lines is searched quickly', () => {
  for (const blank of ['\n', ' \n', '\r\n']) {
    const text = `---\ntitle: a\n---\n${blank.repeat(2_000)}# Title\n`;
    const at = text.indexOf('---\n', 4) + 4;
    assert.deepEqual(edit(text), { from: at, to: at, insert: `\n${NEW_IMPORT}\n\n` }, JSON.stringify(blank));
  }
});
