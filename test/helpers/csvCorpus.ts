// The CSV/TSV corpus: known-good and known-bad files for the codec suites, built in code so every
// byte (BOM, CR, LF, tabs) is exactly what the case says, with no editor or git line-ending
// conversion in between. Each case states the result the codec must give, so the parse suite,
// the round-trip suite and the loader parity suite all read the same truth.
//
// The "export" cases are shaped like what each app writes (Excel's "CSV UTF-8" adds a BOM and
// CRLF; European Excel uses semicolons because the comma is the decimal mark; Google Sheets writes
// CRLF between rows, LF inside cells and no final line break; Numbers writes LF). The three
// `s0-` cases are byte copies of stage S0's fixtures (test/fixtures/cmsSources/), which real Astro
// 5/6/7 builds read. A generator (mulberry32 over a seed) adds random text for the fuzz suites.
// Pure: no I/O.

export interface CsvCaseOptions {
  readonly delimiter: 'detect' | 'comma' | 'semicolon' | 'tab' | 'pipe';
  readonly header: 'first-row' | 'none';
}

export type CsvExpectation =
  | {
      readonly kind: 'table';
      readonly columns: readonly string[];
      readonly rows: readonly (readonly string[])[];
      readonly delimiter?: 'comma' | 'semicolon' | 'tab' | 'pipe';
      readonly notices?: readonly string[];
    }
  | { readonly kind: 'problem'; readonly code: string; readonly message: string; readonly line?: number };

export interface CsvCase {
  readonly name: string;
  readonly text: string;
  readonly options: CsvCaseOptions;
  readonly expect: CsvExpectation;
}

const FIRST: CsvCaseOptions = { delimiter: 'detect', header: 'first-row' };

const table = (
  columns: readonly string[],
  rows: readonly (readonly string[])[],
  extra: { readonly delimiter?: 'comma' | 'semicolon' | 'tab' | 'pipe'; readonly notices?: readonly string[] } = {},
): CsvExpectation => ({ kind: 'table', columns, rows, ...extra });

const problem = (code: string, message: string, line?: number): CsvExpectation =>
  line === undefined ? { kind: 'problem', code, message } : { kind: 'problem', code, message, line };

const manyRows = (count: number): string => ['n', ...Array.from({ length: count }, (_, index) => String(index))].join('\n') + '\n';
const manyColumns = (count: number): string =>
  Array.from({ length: count }, (_, index) => `c${index}`).join(',') + '\n' + Array.from({ length: count }, () => 'v').join(',') + '\n';

export const CSV_CORPUS: readonly CsvCase[] = [
  // RFC 4180.
  { name: 'rfc-basic', text: 'a,b,c\n1,2,3\n', options: FIRST, expect: table(['a', 'b', 'c'], [['1', '2', '3']]) },
  { name: 'rfc-quoted-delimiter', text: 'name,note\nann,"x, y"\n', options: FIRST, expect: table(['name', 'note'], [['ann', 'x, y']]) },
  { name: 'rfc-escaped-quote', text: 'a\n"say ""hi"""\n', options: FIRST, expect: table(['a'], [['say "hi"']]) },
  { name: 'rfc-only-quotes', text: 'a\n""""\n', options: FIRST, expect: table(['a'], [['"']]) },
  { name: 'rfc-embedded-lf', text: 'a,b\n"line1\nline2",x\n', options: FIRST, expect: table(['a', 'b'], [['line1\nline2', 'x']]) },
  { name: 'rfc-embedded-crlf', text: 'a,b\r\n"line1\r\nline2",x\r\n', options: FIRST, expect: table(['a', 'b'], [['line1\r\nline2', 'x']]) },
  { name: 'rfc-quoted-header', text: '"first name","last, name"\nAnn,Lee\n', options: FIRST, expect: table(['first name', 'last, name'], [['Ann', 'Lee']]) },
  { name: 'rfc-empty-fields', text: 'a,b,c\n,,\n', options: FIRST, expect: table(['a', 'b', 'c'], [['', '', '']]) },
  {
    name: 'rfc-trailing-delimiter',
    text: 'a,b,\n1,2,\n',
    options: FIRST,
    expect: table(['a', 'b', 'Column 3'], [['1', '2', '']], { notices: ['header-renamed'] }),
  },
  { name: 'rfc-quoted-all', text: '"a","b"\n"1","2"\n', options: FIRST, expect: table(['a', 'b'], [['1', '2']]) },

  // Line endings, BOM, trailing lines.
  { name: 'crlf', text: 'a,b\r\n1,2\r\n', options: FIRST, expect: table(['a', 'b'], [['1', '2']]) },
  { name: 'cr-only', text: 'a,b\r1,2\r', options: FIRST, expect: table(['a', 'b'], [['1', '2']]) },
  {
    name: 'mixed-endings',
    text: 'a,b\n1,2\r\n3,4\r5,6',
    options: FIRST,
    expect: table(
      ['a', 'b'],
      [
        ['1', '2'],
        ['3', '4'],
        ['5', '6'],
      ],
      { notices: ['line-endings-mixed'] },
    ),
  },
  { name: 'bom', text: '﻿id,name\n1,x\n', options: FIRST, expect: table(['id', 'name'], [['1', 'x']]) },
  { name: 'bom-only', text: '﻿', options: FIRST, expect: table([], []) },
  { name: 'no-final-newline', text: 'a,b\n1,2', options: FIRST, expect: table(['a', 'b'], [['1', '2']]) },
  { name: 'trailing-blank-lines', text: 'a\n1\n\n\n', options: FIRST, expect: table(['a'], [['1']]) },
  {
    name: 'blank-lines-between',
    text: 'a,b\n1,2\n\n3,4\n',
    options: FIRST,
    expect: table(
      ['a', 'b'],
      [
        ['1', '2'],
        ['3', '4'],
      ],
    ),
  },
  { name: 'leading-blank-lines', text: '\n\na,b\n1,2\n', options: FIRST, expect: table(['a', 'b'], [['1', '2']]) },

  // Shapes of real exports.
  {
    name: 'excel-us-csv-utf8',
    text: '﻿Name,Price,Notes\r\nTea,3.5,"Green, loose"\r\nCoffee,4,"Says ""strong"""\r\n',
    options: FIRST,
    expect: table(
      ['Name', 'Price', 'Notes'],
      [
        ['Tea', '3.5', 'Green, loose'],
        ['Coffee', '4', 'Says "strong"'],
      ],
      { delimiter: 'comma' },
    ),
  },
  {
    name: 'excel-european-semicolon',
    text: '﻿Name;Price;Note\r\nTea;3,50;"a;b"\r\nCake;12,00;\r\n',
    options: FIRST,
    expect: table(
      ['Name', 'Price', 'Note'],
      [
        ['Tea', '3,50', 'a;b'],
        ['Cake', '12,00', ''],
      ],
      { delimiter: 'semicolon' },
    ),
  },
  {
    name: 'google-sheets',
    text: 'Name,Bio\r\nAnn,"Line one\nLine two"\r\nBob,Plain',
    options: FIRST,
    expect: table(
      ['Name', 'Bio'],
      [
        ['Ann', 'Line one\nLine two'],
        ['Bob', 'Plain'],
      ],
      { delimiter: 'comma' },
    ),
  },
  {
    name: 'numbers-export',
    text: 'Name,Age,City\nAnn,30,"Paris, FR"\nBob,41,Oslo\n',
    options: FIRST,
    expect: table(
      ['Name', 'Age', 'City'],
      [
        ['Ann', '30', 'Paris, FR'],
        ['Bob', '41', 'Oslo'],
      ],
    ),
  },
  { name: 'tsv', text: 'a\tb\n1\t2, three\n', options: FIRST, expect: table(['a', 'b'], [['1', '2, three']], { delimiter: 'tab' }) },
  { name: 'pipe', text: 'a|b\n1|2', options: FIRST, expect: table(['a', 'b'], [['1', '2']], { delimiter: 'pipe' }) },
  {
    name: 's0-team',
    text: 'slug,name,role,bio,photo,featured,order\nzed,Zed,Ops,Z,https://example.com/z.png,false,3\nanna,Anna,"Lead, design","Line one\nline two",,yes,1\nben,Ben,Dev,"Says ""hi""",,0,\n',
    options: FIRST,
    expect: table(
      ['slug', 'name', 'role', 'bio', 'photo', 'featured', 'order'],
      [
        ['zed', 'Zed', 'Ops', 'Z', 'https://example.com/z.png', 'false', '3'],
        ['anna', 'Anna', 'Lead, design', 'Line one\nline two', '', 'yes', '1'],
        ['ben', 'Ben', 'Dev', 'Says "hi"', '', '0', ''],
      ],
      { delimiter: 'comma' },
    ),
  },
  {
    name: 's0-team-crlf-bom',
    text: '﻿slug,name,role\r\nzed,Zed,Ops\r\nanna,Anna,"Lead, design"\r\n',
    options: FIRST,
    expect: table(
      ['slug', 'name', 'role'],
      [
        ['zed', 'Zed', 'Ops'],
        ['anna', 'Anna', 'Lead, design'],
      ],
    ),
  },
  {
    name: 's0-team-tsv',
    text: 'slug\tname\trole\nzed\tZed\tOps\nanna\tAnna\tLead, design\n',
    options: { delimiter: 'tab', header: 'first-row' },
    expect: table(
      ['slug', 'name', 'role'],
      [
        ['zed', 'Zed', 'Ops'],
        ['anna', 'Anna', 'Lead, design'],
      ],
    ),
  },

  // Data that looks like something else.
  {
    name: 'hash-rows-are-data',
    text: 'id,name\n#1,hash\n# comment,x\n',
    options: FIRST,
    expect: table(
      ['id', 'name'],
      [
        ['#1', 'hash'],
        ['# comment', 'x'],
      ],
    ),
  },
  { name: 'formula-looking', text: 'a\n=SUM(A1)\n+1\n-5\n@x\n', options: FIRST, expect: table(['a'], [['=SUM(A1)'], ['+1'], ['-5'], ['@x']]) },
  { name: 'unicode', text: 'naïve,日本\nü,🙂\n', options: FIRST, expect: table(['naïve', '日本'], [['ü', '🙂']]) },
  { name: 'spaces-kept', text: 'a,b\n  x  , y\n', options: FIRST, expect: table(['a', 'b'], [['  x  ', ' y']]) },
  { name: 'space-before-quote', text: 'a,b\n "x",y\n', options: FIRST, expect: table(['a', 'b'], [[' "x"', 'y']], { notices: ['quote-in-field'] }) },
  { name: 'stray-quote-after-close', text: 'a,b\n"abc"def,2\n', options: FIRST, expect: table(['a', 'b'], [['abcdef', '2']], { notices: ['quote-stray'] }) },
  { name: 'quote-mid-field', text: 'h\n5\'10"\n', options: FIRST, expect: table(['h'], [['5\'10"']], { notices: ['quote-in-field'] }) },

  // Small and degenerate files.
  { name: 'empty-file', text: '', options: FIRST, expect: table([], []) },
  { name: 'only-blank-lines', text: '\n\r\n\n', options: FIRST, expect: table([], [], { notices: ['line-endings-mixed'] }) },
  { name: 'header-only', text: 'a,b,c\n', options: FIRST, expect: table(['a', 'b', 'c'], []) },
  { name: 'header-only-no-newline', text: 'a,b,c', options: FIRST, expect: table(['a', 'b', 'c'], []) },
  { name: 'one-column', text: 'name\nann\nbob\n', options: FIRST, expect: table(['name'], [['ann'], ['bob']], { delimiter: 'comma' }) },
  { name: 'one-column-empty-value', text: 'name\n""\nbob\n', options: FIRST, expect: table(['name'], [[''], ['bob']]) },

  // Headers.
  {
    name: 'duplicate-and-empty-headers',
    text: 'name,name,,Column 3,name\n1,2,3,4,5\n',
    options: FIRST,
    expect: table(['name', 'name 2', 'Column 3 2', 'Column 3', 'name 3'], [['1', '2', '3', '4', '5']], {
      notices: ['header-renamed', 'header-renamed', 'header-renamed'],
    }),
  },
  { name: 'header-whitespace-trimmed', text: ' a , b\n1,2\n', options: FIRST, expect: table(['a', 'b'], [['1', '2']]) },
  {
    name: 'no-header-mode',
    text: 'x,y\n1,2,3\n',
    options: { delimiter: 'detect', header: 'none' },
    expect: table(
      ['Column 1', 'Column 2', 'Column 3'],
      [
        ['x', 'y'],
        ['1', '2', '3'],
      ],
      { notices: ['row-short'] },
    ),
  },
  {
    name: 'explicit-delimiter-wins',
    text: 'a;b,c\n1;2,3\n',
    options: { delimiter: 'comma', header: 'first-row' },
    expect: table(['a;b', 'c'], [['1;2', '3']]),
  },

  // Ragged rows are kept and reported.
  {
    name: 'ragged',
    text: 'a,b,c\n1,2\n1,2,3,4\n',
    options: FIRST,
    expect: table(
      ['a', 'b', 'c'],
      [
        ['1', '2'],
        ['1', '2', '3', '4'],
      ],
      { notices: ['row-short', 'row-long'] },
    ),
  },

  // At the limits: allowed.
  {
    name: 'rows-at-limit',
    text: manyRows(5_000),
    options: FIRST,
    expect: { kind: 'table', columns: ['n'], rows: Array.from({ length: 5_000 }, (_, index) => [String(index)]) },
  },
  {
    name: 'columns-at-limit',
    text: manyColumns(64),
    options: { delimiter: 'comma', header: 'first-row' },
    expect: table(
      Array.from({ length: 64 }, (_, index) => `c${index}`),
      [Array.from({ length: 64 }, () => 'v')],
    ),
  },
  { name: 'cell-at-limit', text: `a\n${'x'.repeat(10_000)}\n`, options: FIRST, expect: table(['a'], [['x'.repeat(10_000)]]) },
  { name: 'header-at-limit', text: `${'h'.repeat(128)}\n1\n`, options: FIRST, expect: table(['h'.repeat(128)], [['1']]) },

  // Known-bad.
  { name: 'unclosed-quote', text: 'a,b\n1,"oops\n2,3\n', options: FIRST, expect: problem('quote-unclosed', 'A quote opened on line 2 is never closed.', 2) },
  { name: 'unclosed-quote-last-char', text: 'a\n"', options: FIRST, expect: problem('quote-unclosed', 'A quote opened on line 2 is never closed.', 2) },
  { name: 'rows-over-limit', text: manyRows(5_001), options: FIRST, expect: problem('rows-over-limit', 'This file has more than 5,000 rows.') },
  { name: 'ten-thousand-rows', text: manyRows(10_000), options: FIRST, expect: problem('rows-over-limit', 'This file has more than 5,000 rows.') },
  {
    name: 'columns-over-limit',
    text: manyColumns(65),
    options: { delimiter: 'comma', header: 'first-row' },
    expect: problem('columns-over-limit', 'Line 1 has more than 64 columns.', 1),
  },
  {
    name: 'cell-over-limit',
    text: `a\n${'x'.repeat(10_001)}\n`,
    options: FIRST,
    expect: problem('cell-over-limit', 'A cell on line 2 is longer than 10,000 characters.', 2),
  },
  {
    name: 'huge-quoted-field-with-newlines',
    text: `a\n"${'line\n'.repeat(2_001)}"\n`,
    options: FIRST,
    expect: problem('cell-over-limit', 'A cell on line 2 is longer than 10,000 characters.', 2),
  },
  {
    name: 'header-over-limit',
    text: `${'h'.repeat(129)}\n1\n`,
    options: FIRST,
    expect: problem('header-over-limit', 'A column name on line 1 is longer than 128 characters.', 1),
  },
  { name: 'bytes-over-limit', text: 'x'.repeat(8 * 1024 * 1024 + 1), options: FIRST, expect: problem('bytes-over-limit', 'This file is larger than 8 MB.') },
  {
    name: 'bytes-over-limit-multibyte',
    text: 'é'.repeat(4 * 1024 * 1024 + 1),
    options: FIRST,
    expect: problem('bytes-over-limit', 'This file is larger than 8 MB.'),
  },
  {
    name: 'blank-lines-over-limit',
    text: 'a\n' + '\n'.repeat(1_001),
    options: FIRST,
    expect: problem('blank-lines-over-limit', 'This file has more than 1,000 empty lines.'),
  },
];

/** mulberry32: a small deterministic generator, so a failing case names a seed that replays. */
export function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let mixed = state;
    mixed = Math.imul(mixed ^ (mixed >>> 15), mixed | 1);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}

// Characters that matter to CSV, weighted toward the ones that break naive readers.
const ALPHABET = ['a', 'b', 'Z', '1', '0', ' ', ',', ',', ';', '\t', '|', '"', '"', '\n', '\r', '\r\n', '#', '=', 'é', '🙂', '﻿'];

/** Random text from the CSV alphabet: often invalid, sometimes valid, never too big. */
export function randomCsvText(lengthMax: number, random: () => number): string {
  const length = Math.floor(random() * lengthMax);
  let text = '';
  for (let index = 0; index < length; index += 1) {
    text += ALPHABET[Math.floor(random() * ALPHABET.length)] ?? 'a';
  }
  return text;
}

/** A random cell value: empty, plain, or full of delimiters, quotes and line breaks. */
export function randomCsvValue(random: () => number): string {
  const kind = Math.floor(random() * 4);
  if (kind === 0) {
    return '';
  }
  return randomCsvText(kind === 1 ? 6 : 14, random);
}
