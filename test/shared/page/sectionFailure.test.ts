// Goal: the contract for a section of the canvas page that failed to render (shared/page/sectionFailure.ts) holds on
// every side. The dev server's placeholder carries the component's name, the error's words and the file, escaped, so
// no error text can become markup; the frame reads every placeholder back in page order; the app's parser accepts a
// well-formed report and refuses each malformed shape; and an error's words lose terminal colours and keep a bound.
// Method: build placeholders with sectionFailureHtml, read them back through a minimal stand-in for querySelectorAll
// that parses the attributes the builder wrote, and drive parseSectionFailures with known-good and known-bad input.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  SECTION_FAILURE_ATTRIBUTES,
  SECTION_FAILURE_LIMITS,
  SECTION_FAILURE_TAG,
  parseSectionFailures,
  readSectionFailures,
  sectionFailureHtml,
  sectionFailureMessage,
  sectionFailuresKey,
  type SectionFailureHolder,
} from '#dist/shared/page/sectionFailure.js';

const HERO = { name: 'Hero', file: 'src/components/Hero.astro', message: 'Cannot read properties of undefined (reading "items")' };

// The attributes of every placeholder in `html`, as a document would hand them to readSectionFailures.
function placeholdersIn(html: string): SectionFailureHolder {
  const unescape = (text: string): string =>
    text
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&amp;/g, '&');
  const elements = [...html.matchAll(new RegExp(`<${SECTION_FAILURE_TAG} ([^>]*)>`, 'g'))].map((match) => {
    const attributes = new Map([...(match[1] ?? '').matchAll(/([\w-]+)="([^"]*)"/g)].map((pair) => [pair[1], unescape(pair[2] ?? '')]));
    return { getAttribute: (name: string) => attributes.get(name) };
  });
  return { querySelectorAll: () => elements };
}

test('a placeholder names the component, the error and the file, and reads back as it was written', () => {
  const html = sectionFailureHtml(HERO);
  assert.ok(html.startsWith(`<${SECTION_FAILURE_TAG} `));
  assert.ok(html.endsWith(`</${SECTION_FAILURE_TAG}>`));
  assert.match(html, />Hero</);
  assert.match(html, /src\/components\/Hero\.astro/);
  assert.deepEqual(readSectionFailures(placeholdersIn(html)), [HERO]);
});

test('an error that holds markup stays words', () => {
  const hostile = { name: 'Card', file: 'src/components/Card.astro', message: '<img src=x onerror="alert(1)"> & \'quoted\'' };
  const html = sectionFailureHtml(hostile);
  assert.doesNotMatch(html, /<img/);
  assert.doesNotMatch(html, /onerror="/);
  assert.deepEqual(readSectionFailures(placeholdersIn(html)), [hostile]);
});

test('every placeholder on a page is read, in page order', () => {
  const second = { ...HERO, name: 'Pricing', file: 'src/components/Pricing.astro' };
  const page = `<main>${sectionFailureHtml(HERO)}<p>fine</p>${sectionFailureHtml(second)}</main>`;
  assert.deepEqual(readSectionFailures(placeholdersIn(page)), [HERO, second]);
  assert.deepEqual(readSectionFailures(placeholdersIn('<main><p>whole</p></main>')), []);
});

test('a placeholder missing a fact is not reported', () => {
  const html = sectionFailureHtml(HERO).replace(`${SECTION_FAILURE_ATTRIBUTES.file}="`, 'data-other="');
  assert.deepEqual(readSectionFailures(placeholdersIn(html)), []);
});

test('the report parses when well formed and is refused in every other shape', () => {
  assert.deepEqual(parseSectionFailures([HERO]), [HERO]);
  assert.deepEqual(parseSectionFailures([]), []);
  const bad: readonly unknown[] = [
    undefined,
    'Hero',
    { failures: [HERO] },
    [0],
    [{ ...HERO, name: '' }],
    [{ ...HERO, file: 42 }],
    [{ name: 'Hero', file: 'a.astro' }],
    [{ ...HERO, message: 'x'.repeat(SECTION_FAILURE_LIMITS.messageCharsMax + 1) }],
    [{ ...HERO, file: 'x'.repeat(SECTION_FAILURE_LIMITS.fileCharsMax + 1) }],
    [HERO, { ...HERO, name: 7 }],
  ];
  for (const input of bad) {
    assert.equal(parseSectionFailures(input), undefined, JSON.stringify(input) ?? 'undefined');
  }
});

test('an error’s words lose terminal colours, fall back to its name, and keep their bound', () => {
  const ESCAPE = String.fromCharCode(27);
  assert.equal(sectionFailureMessage(new Error(`${ESCAPE}[31mboom${ESCAPE}[39m happened`)), 'boom happened');
  assert.equal(sectionFailureMessage(new TypeError('')), 'TypeError');
  assert.equal(sectionFailureMessage('plain'), 'plain');
  const long = sectionFailureMessage(new Error('y'.repeat(SECTION_FAILURE_LIMITS.messageCharsMax * 2)));
  assert.equal(long.length, SECTION_FAILURE_LIMITS.messageCharsMax);
  assert.deepEqual(parseSectionFailures([{ ...HERO, message: long }]), [{ ...HERO, message: long }]);
});

test('the same failures are the same news; a different one is not', () => {
  assert.equal(sectionFailuresKey([HERO]), sectionFailuresKey([{ ...HERO }]));
  assert.notEqual(sectionFailuresKey([HERO]), sectionFailuresKey([{ ...HERO, message: 'other' }]));
  assert.notEqual(sectionFailuresKey([HERO]), sectionFailuresKey([]));
});

test('a placeholder without a name or a file is a programmer error', () => {
  assert.throws(() => sectionFailureHtml({ ...HERO, name: '' }), /sectionFailureHtml: a failure names its component/);
  assert.throws(() => sectionFailureHtml({ ...HERO, file: '' }), /sectionFailureHtml: a failure names its file/);
});
