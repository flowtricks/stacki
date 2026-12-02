// Goal: pin which project files may be drawn as the small picture of an image import (picker rows and chips),
// and the limits that keep that cheap and safe. The picture is only ever a file in the project's own asset
// listing; a missing, oversized, non-image or directory entry gets the icon, never a picture and never an error.
//
// Method: the real rules (src/ui/importedImagePicture.ts), bundled with esbuild and fed hand-made listings.
// Positive: each allowed extension, a file exactly at the size limit, the key shared with the Assets panel.
// Negative: no listing, no rel, unknown rel, a directory, a video, a font, a file one byte over the limit,
// a path that only resembles another entry, and rows past the row limit.

const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const { buildSync } = require('esbuild');
const { ROOT, repoPath } = require('../../helpers/sources.js');

const directory = repoPath('node_modules/.stacki-test/imported-image-picture');
fs.mkdirSync(directory, { recursive: true });
const output = path.join(directory, 'imported-image-picture.cjs');
buildSync({
  stdin: {
    contents: "export * from './src/ui/importedImagePicture';",
    resolveDir: ROOT,
    loader: 'ts',
  },
  outfile: output,
  bundle: true,
  platform: 'node',
  format: 'cjs',
  logLevel: 'silent',
});
const { pictureEntryOf, rowMayDrawPicture, importPictureKey, IMPORT_PICTURE_BYTES_MAX, IMPORT_PICTURE_ROWS_MAX } = require(output);

function file(rel, size = 1000) {
  const name = rel.split('/').pop();
  return { rel, name, parent: 'src/assets', root: 'src', isDir: false, size, abs: `/project/${rel}`, modifiedMs: 5 };
}

test('each raster and svg extension is drawn', () => {
  for (const extension of ['png', 'jpg', 'jpeg', 'gif', 'webp', 'avif', 'svg', 'bmp', 'PNG']) {
    const entry = file(`src/assets/a.${extension}`);
    assert.equal(pictureEntryOf([entry], entry.rel), entry, extension);
  }
});

test('a file exactly at the size limit is drawn; one byte over is not', () => {
  const edge = file('src/assets/edge.png', IMPORT_PICTURE_BYTES_MAX);
  const over = file('src/assets/over.png', IMPORT_PICTURE_BYTES_MAX + 1);
  assert.equal(pictureEntryOf([edge, over], edge.rel), edge);
  assert.equal(pictureEntryOf([edge, over], over.rel), undefined);
});

test('nothing is drawn without a listing, a path, or a matching file', () => {
  const entry = file('src/assets/a.png');
  assert.equal(pictureEntryOf(undefined, entry.rel), undefined);
  assert.equal(pictureEntryOf([entry], undefined), undefined);
  assert.equal(pictureEntryOf([entry], ''), undefined);
  assert.equal(pictureEntryOf([entry], 'src/assets/b.png'), undefined);
  assert.equal(pictureEntryOf([entry], 'assets/a.png'), undefined);
  assert.equal(pictureEntryOf([], entry.rel), undefined);
});

test('a directory, a video, a font and a script are never drawn', () => {
  const directoryEntry = { rel: 'src/assets/folder.png', name: 'folder.png', parent: 'src/assets', root: 'src', isDir: true };
  const others = [file('src/assets/a.mp4'), file('src/assets/a.woff2'), file('src/assets/a.ts'), file('src/assets/a.png.txt'), file('src/assets/png')];
  for (const entry of [directoryEntry, ...others]) {
    assert.equal(pictureEntryOf([entry], entry.rel), undefined, entry.rel);
  }
});

test('the cache key is the Assets panel key, so a small copy made there is reused', () => {
  assert.equal(importPictureKey(file('src/assets/a.png', 12)), '/project/src/assets/a.png\u000012\u00005');
  const noStamp = { ...file('src/assets/a.png', 12), modifiedMs: undefined };
  assert.equal(importPictureKey(noStamp), '/project/src/assets/a.png\u000012\u0000');
});

test('only the first rows draw a picture', () => {
  assert.equal(rowMayDrawPicture(0), true);
  assert.equal(rowMayDrawPicture(IMPORT_PICTURE_ROWS_MAX - 1), true);
  assert.equal(rowMayDrawPicture(IMPORT_PICTURE_ROWS_MAX), false);
  assert.equal(rowMayDrawPicture(-1), false);
  assert.throws(() => rowMayDrawPicture(1.5), /whole number/);
  assert.throws(() => rowMayDrawPicture(Number.NaN), /whole number/);
});
