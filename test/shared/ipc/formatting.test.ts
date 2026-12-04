// Goal: the renderer trusts a formatting reply only after the contract's parsers accept it: a formatted text within
// the output bound, a failure with a known code and a bounded one-line detail, and format info whose detection,
// resolution, style and extensions are each a known shape. Each known-bad shape is refused, and a request's text past
// the input bound never leaves the renderer.
// Method: a known-good reply of each kind, then each corruption in turn, pinning the message.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FORMAT_LIMITS, formatDetail, infoFormats, parseFormatInfo, parseFormatTextReply, type FormatInfo } from '#dist/shared/ipc/formatting.js';
import { parseIpcPayload } from '#dist/shared/ipc/ipcPayloads.js';
import { parseCodeFormatReply } from '#dist/shared/ipc/codeIntel.js';

const info: FormatInfo = {
  setting: { formatter: 'project' },
  settingReadable: true,
  detection: { kind: 'formatter', id: 'prettier', source: 'config', file: '.prettierrc' },
  resolved: { kind: 'formatter', id: 'prettier', packageName: 'prettier', version: '3.10.2' },
  style: { useTabs: true, tabWidth: 4, printWidth: 100 },
  extensions: ['.ts', '.astro'],
  installed: ['prettier'],
};

test('known-good replies parse', () => {
  assert.deepEqual(parseFormatTextReply({ ok: true, value: { text: 'a\n' } }), { ok: true, value: { text: 'a\n' } });
  assert.deepEqual(parseFormatTextReply({ ok: false, error: { code: 'failed', detail: 'SyntaxError' } }), {
    ok: false,
    error: { code: 'failed', detail: 'SyntaxError' },
  });
  assert.deepEqual(parseFormatInfo(info), info);
  const none = {
    ...info,
    detection: { kind: 'other', name: 'dprint', file: 'dprint.json' },
    resolved: { kind: 'none', reason: 'other', other: 'dprint' },
    extensions: [],
    installed: [],
  };
  assert.deepEqual(parseFormatInfo(none), none);
  assert.equal(infoFormats(info, 'src/pages/Index.ASTRO'), true);
  assert.equal(infoFormats(info, 'README.md'), false);
});

test('each bad reply is refused', () => {
  const badText: readonly (readonly [unknown, RegExp])[] = [
    [{ ok: true, value: { text: 3 } }, /Expected string/],
    [{ ok: false, error: { code: 'exploded' } }, /unknown error code/],
    [{ ok: false, error: { code: 'failed', detail: 'x'.repeat(FORMAT_LIMITS.detailCharsMax + 5) } }, /detail exceeds/],
    ['nope', /Expected object/],
  ];
  for (const [input, message] of badText) {
    assert.throws(() => parseFormatTextReply(input), message);
  }
  const badInfo: readonly (readonly [unknown, RegExp])[] = [
    [{ ...info, extensions: ['ts'] }, /an extension is a dot/],
    [{ ...info, installed: ['prettier', 'prettier'] }, /listed twice/],
    [{ ...info, style: { tabWidth: 99 } }, /tab width is out of bounds/],
    [{ ...info, resolved: { kind: 'formatter', id: 'prettier', packageName: 'evil', version: '1' } }, /does not run this formatter/],
    [{ ...info, resolved: { kind: 'none', reason: 'tired' } }, /unknown reason/],
    [{ ...info, detection: { kind: 'formatter', id: 'prettier', source: 'guess', file: 'x' } }, /unknown detection source/],
    [{ ...info, setting: { formatter: 'gofmt' } }, /formatter is one of/],
  ];
  for (const [input, message] of badInfo) {
    assert.throws(() => parseFormatInfo(input), message);
  }
});

test('the formatting channels take a project path only', () => {
  assert.deepEqual(parseIpcPayload('format:info', { projectPath: '/site' }), { projectPath: '/site' });
  assert.deepEqual(parseIpcPayload('format:addAstroSupport', { projectPath: '/site' }), { projectPath: '/site' });
  assert.throws(() => parseIpcPayload('format:info', { projectPath: 3 }));
});

test('code:format answers the project formatter choice, parsed like its other answers', () => {
  assert.deepEqual(parseCodeFormatReply({ kind: 'off' }), { kind: 'off' });
  assert.deepEqual(parseCodeFormatReply({ kind: 'needs-astro-plugin' }), { kind: 'needs-astro-plugin' });
  assert.deepEqual(parseCodeFormatReply({ kind: 'not-installed', formatter: 'Biome' }), { kind: 'not-installed', formatter: 'Biome' });
  assert.deepEqual(parseCodeFormatReply({ kind: 'other-formatter', formatter: 'dprint' }), { kind: 'other-formatter', formatter: 'dprint' });
  assert.throws(() => parseCodeFormatReply({ kind: 'not-installed' }), /Expected string/);
});

test('a detail is one bounded line', () => {
  assert.equal(formatDetail('\n\n  [error] a.ts: bad\n  at x\n'), '[error] a.ts: bad');
  assert.equal(formatDetail('y'.repeat(1000)).length, FORMAT_LIMITS.detailCharsMax + 1);
});
