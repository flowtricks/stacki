// Goal: a font file is told by its contents, never its name, and every hostile or damaged file is refused as
// "damaged" or "not a font" without a crash or an unbounded read. Method: synthetic TTF, OTF, WOFF and WOFF2
// files (test/helpers/fontFiles.ts) read back field by field, the real Inter WOFF2 the build fixture uses,
// then each format cut short, given impossible counts and offsets, renamed, or wrapped as a collection.
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import test from 'node:test';
import { readFontMetadata } from '#dist/electron/project/fonts/fontMetadata.js';
import { formatOfName, formatsAgree, sniffFontFormat } from '#dist/shared/properties/fonts/fontFormat.js';
import { sfnt, woff, woff2, type FontSpec } from '../../../helpers/fontFiles.ts';

const SPEC: FontSpec = { family: 'Clash Display', weight: 600, italic: true, license: 'SIL Open Font License 1.1' };

function metadata(bytes: Uint8Array) {
  const read = readFontMetadata(bytes);
  assert.equal(read.kind, 'font');
  assert.ok(read.kind === 'font');
  return read.metadata;
}

test('each format reads back the family, weight, style and license it was written with', () => {
  const cases = [
    ['ttf', sfnt(SPEC)],
    ['otf', sfnt({ ...SPEC, outlines: 'otf' })],
    ['woff', woff(SPEC)],
    ['woff2', woff2(SPEC)],
  ] as const;
  for (const [format, bytes] of cases) {
    const read = metadata(bytes);
    assert.equal(read.format, format);
    assert.equal(read.family, 'Clash Display');
    assert.equal(read.weight, 600);
    assert.equal(read.style, 'italic');
    assert.equal(read.license, 'SIL Open Font License 1.1');
    assert.deepEqual(read.axes, []);
  }
});

test('a variable font reports its weight range', () => {
  for (const bytes of [sfnt({ family: 'Flex', weightRange: [100, 900] }), woff2({ family: 'Flex', weightRange: [100, 900] })]) {
    assert.deepEqual(metadata(bytes).axes, [{ tag: 'wght', min: 100, max: 900 }]);
  }
});

test('the real Inter WOFF2 from the build fixture reads as Inter, regular, 400', () => {
  const read = metadata(fs.readFileSync('studio/test/fixtures/site/src/assets/fonts/inter-regular.woff2'));
  assert.equal(read.format, 'woff2');
  assert.match(read.family ?? '', /^Inter/);
  assert.equal(read.weight, 400);
  assert.equal(read.style, 'normal');
  assert.match(read.license ?? '', /Open Font License/);
});

test('a font with no names still reads, with no family', () => {
  assert.equal(metadata(sfnt({})).family, undefined);
});

test('damaged, truncated and hostile files are refused, never thrown', () => {
  const good = [sfnt(SPEC), woff(SPEC), woff2(SPEC)];
  for (const bytes of good) {
    for (const length of [12, 20, 44, 60, Math.floor(bytes.length / 2), bytes.length - 3]) {
      const read = readFontMetadata(bytes.subarray(0, length));
      assert.ok(read.kind === 'damaged' || read.kind === 'not-font', `cut to ${length}: ${read.kind}`);
    }
  }
  // A table count far past any real font.
  const many = Buffer.from(sfnt(SPEC));
  many.writeUInt16BE(60_000, 4);
  assert.equal(readFontMetadata(many).kind, 'damaged');
  // A table that claims to start past the end of the file.
  const pointing = Buffer.from(sfnt(SPEC));
  pointing.writeUInt32BE(0x7fffffff, 12 + 8);
  assert.equal(readFontMetadata(pointing).kind, 'damaged');
  // A WOFF table that claims to inflate to more than the cap.
  const swollen = Buffer.from(woff(SPEC));
  swollen.writeUInt32BE(0xfffffff0, 44 + 12);
  assert.equal(readFontMetadata(swollen).kind, 'damaged');
  // A WOFF2 whose compressed stream is noise.
  const noisy = Buffer.from(woff2(SPEC));
  noisy.fill(0x5a, noisy.length - 20);
  assert.equal(readFontMetadata(noisy).kind, 'damaged');
  // A head table without its fixed number is not a font.
  const headless = Buffer.from(sfnt(SPEC));
  const at = headless.indexOf(Buffer.from([0x5f, 0x0f, 0x3c, 0xf5]));
  headless.writeUInt32BE(0, at);
  assert.equal(readFontMetadata(headless).kind, 'damaged');
});

test('collections and other files are told apart from fonts', () => {
  const collection = Buffer.concat([Buffer.from('ttcf'), Buffer.alloc(20)]);
  assert.equal(readFontMetadata(collection).kind, 'collection');
  assert.equal(readFontMetadata(Buffer.from('\x89PNG\r\n\x1a\n0000000000')).kind, 'not-font');
  assert.equal(readFontMetadata(Buffer.alloc(4)).kind, 'not-font');
  assert.deepEqual(sniffFontFormat(Buffer.from('wOF2000000000000')), { kind: 'font', format: 'woff2' });
});

test('file names name formats, and TrueType inside an .otf name agrees', () => {
  assert.equal(formatOfName('Inter.WOFF2'), 'woff2');
  assert.equal(formatOfName('a.ttc'), 'collection');
  assert.equal(formatOfName('a.svg'), undefined);
  assert.equal(formatOfName('woff2'), undefined);
  assert.equal(formatsAgree('otf', 'ttf'), true);
  assert.equal(formatsAgree('woff2', 'ttf'), false);
});
