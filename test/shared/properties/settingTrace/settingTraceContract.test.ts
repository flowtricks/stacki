// Goal: the setting-trace contract admits exactly the shapes the host and the screens exchange, with its bounds,
// and refuses each bad one at the door: requests (a setting's path, a literal edit, an undo step) and replies (a
// trace, a plan, a change). A secret's value can never arrive in a reply, whatever the host claims.
// Method: one known-good value per parser, then each field corrupted in turn, including values that become invalid
// at a bound (one character, one segment, one hop over).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  parseLiteralEditRequest,
  parseTracePath,
  parseTraceRequest,
  parseTraceRevertRequest,
  secretLooking,
  traceFile,
} from '#dist/shared/properties/settingTrace/settingTraceContract.js';
import { SETTING_TRACE_LIMITS } from '#dist/shared/properties/settingTrace/settingTraceLimits.js';
import { parseLiteralChanged, parseLiteralPlan, parseSettingTrace, parseTraceResult } from '#dist/shared/properties/settingTrace/settingTraceReplies.js';

const SITE = { file: 'src/consts.ts', revision: 'a'.repeat(64), start: 10, end: 31, original: '"https://example.com"' };
const SPAN = { file: 'src/consts.ts', line: 3, lineLast: 3 };
const TRACE = {
  file: 'astro.config.mjs',
  span: { file: 'astro.config.mjs', line: 5, lineLast: 5 },
  hops: [{ kind: 'name', label: 'SITE_URL', span: SPAN }],
  value: { kind: 'literal', value: 'https://example.com', site: SITE },
};

test('requests: a path, a literal edit and an undo step, and every bad shape refused', () => {
  assert.deepEqual(parseTraceRequest({ path: ['i18n', 'routing', 'prefixDefaultLocale'] }), { path: ['i18n', 'routing', 'prefixDefaultLocale'] });
  assert.throws(() => parseTracePath('site'), /list of names/);
  assert.throws(() => parseTracePath(Array.from({ length: SETTING_TRACE_LIMITS.pathSegmentsMax + 1 }, () => 'a')), /one to a few/);
  assert.throws(() => parseTracePath(['a'.repeat(SETTING_TRACE_LIMITS.keyCharsMax + 1)]), /short name/);
  assert.throws(() => parseTracePath(['a.b']), /property name/);
  assert.deepEqual(parseLiteralEditRequest({ site: SITE, value: 'https://example.org' }), { site: SITE, value: 'https://example.org' });
  assert.deepEqual(parseLiteralEditRequest({ site: SITE, value: false }).value, false);
  assert.throws(() => parseLiteralEditRequest({ site: SITE, value: Number.NaN }), /finite/);
  assert.throws(() => parseLiteralEditRequest({ site: SITE, value: 'x'.repeat(SETTING_TRACE_LIMITS.valueCharsMax + 1) }), /too long/);
  assert.throws(() => parseLiteralEditRequest({ site: SITE, value: { a: 1 } }));
  assert.throws(() => parseLiteralEditRequest({ site: { ...SITE, end: SITE.start }, value: 'x' }), /at least one/);
  assert.throws(() => parseLiteralEditRequest({ site: { ...SITE, revision: 7 }, value: 'x' }));
  for (const file of ['/etc/passwd', '../outside.ts', 'src/../../x.ts', 'src\\consts.ts', '', 'src//x.ts']) {
    assert.throws(() => traceFile(file), /inside the project|short project path/, file);
  }
  assert.deepEqual(parseTraceRevertRequest({ token: 'abc-1', direction: 'redo' }), { token: 'abc-1', direction: 'redo' });
  assert.throws(() => parseTraceRevertRequest({ token: 'a b', direction: 'undo' }), /Unknown undo step/);
  assert.throws(() => parseTraceRevertRequest({ token: 'abc', direction: 'sideways' }), /back or forward/);
});

test('replies: a trace, a plan, a change, and every bad shape refused', () => {
  assert.deepEqual(parseSettingTrace(TRACE), TRACE);
  assert.deepEqual(parseSettingTrace({ file: 'astro.config.mjs', hops: [], value: { kind: 'unresolved', reason: 'call' } }).span, undefined);
  assert.throws(() => parseSettingTrace({ ...TRACE, value: { kind: 'unresolved', reason: 'because' } }), /Unexpected/);
  assert.throws(() => parseSettingTrace({ ...TRACE, span: { ...SPAN, line: 0 } }), /1-based/);
  assert.throws(() => parseSettingTrace({ ...TRACE, span: { ...SPAN, lineLast: 2 } }), /on or after/);
  assert.throws(() => parseSettingTrace({ ...TRACE, hops: [{ kind: 'name', label: '', span: SPAN }] }), /has a label/);
  assert.throws(() => parseSettingTrace({ ...TRACE, hops: Array.from({ length: SETTING_TRACE_LIMITS.hopsMax + 2 }, () => TRACE.hops[0]) }), /bounded/);
  assert.throws(() => parseSettingTrace({ ...TRACE, value: { kind: 'env', name: 'SITE URL', set: true, masked: false } }), /plain name/);
  // A secret's value never arrives: not when the host says it is masked, not when its name looks secret.
  assert.throws(() => parseSettingTrace({ ...TRACE, value: { kind: 'env', name: 'SITE', set: true, masked: true, value: 'x' } }), /never sent/);
  assert.throws(() => parseSettingTrace({ ...TRACE, value: { kind: 'env', name: 'STRIPE_SECRET', set: true, masked: false, value: 'x' } }), /never sent/);
  assert.deepEqual(parseSettingTrace({ ...TRACE, value: { kind: 'env', name: 'PUBLIC_SITE', set: true, masked: false, value: 'https://a.b' } }).value, {
    kind: 'env',
    name: 'PUBLIC_SITE',
    set: true,
    masked: false,
    value: 'https://a.b',
  });
  const preview = { file: 'src/consts.ts', line: 3, removed: ['a'], added: ['b'], more: 0, created: false };
  assert.equal(parseLiteralPlan({ changes: [preview] }).changes.length, 1);
  assert.throws(() => parseLiteralPlan({ changes: [preview, preview] }), /one file/);
  assert.deepEqual(parseLiteralChanged({ undo: 'step-1' }), { undo: 'step-1' });
  assert.deepEqual(parseTraceResult({ ok: false, error: { code: 'changed' } }, parseLiteralChanged), { ok: false, error: { code: 'changed' } });
  assert.throws(() => parseTraceResult({ ok: false, error: { code: 'nope' } }, parseLiteralChanged), /Unexpected/);
});

test('secret-looking names', () => {
  for (const name of ['API_KEY', 'GITHUB_TOKEN', 'DB_PASSWORD', 'STRIPE_SECRET_KEY', 'AUTH_SECRET', 'DATABASE_URL', 'PRIVATE_THING']) {
    assert.equal(secretLooking(name), true, name);
  }
  for (const name of ['SITE_URL', 'PUBLIC_SITE', 'BASE_PATH', 'PORT', 'KEYBOARD_LAYOUT']) {
    assert.equal(secretLooking(name), false, name);
  }
});
