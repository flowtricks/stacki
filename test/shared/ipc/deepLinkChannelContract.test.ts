// Goal: the `stacki://` channels (shared/ipc/deepLinkChannel.ts) carry only what main means to say: an offer under an
// id main made, a known notice, Open or Cancel for an id, and the outcome; a page can never name a remote or a folder.
// Method: each known-good shape passes and comes back equal, through the IPC inventory too; each malformed one (an id
// that is not 32 hex characters, an unknown answer, kind or reason, a relative path, an empty label, too many
// messages, a page a link could not name) is refused.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  DEEP_LINK_CHANNEL_LIMITS,
  DEEP_LINK_FAILURES,
  parseDeepLinkMessage,
  parseDeepLinkMessages,
  parseDeepLinkOffer,
  parseDeepLinkOutcome,
  parseProjectOpenLink,
} from '#dist/shared/ipc/deepLinkChannel.js';
import { DEEP_LINK_REJECTIONS } from '#dist/shared/ipc/deepLink.js';
import { parseIpcPayload } from '#dist/shared/ipc/ipcPayloads.js';

const id = '0123456789abcdef0123456789abcdef';
const download = {
  kind: 'download',
  id,
  projectName: 'fernlow',
  host: 'github.com',
  repositoryPath: 'owner/fernlow',
  branch: 'main',
  subfolder: 'apps/site',
  destination: '/Users/me/Documents/Stacki/fernlow',
};
const existing = { kind: 'existing', id, projectName: 'fernlow', host: 'github.com', repositoryPath: 'owner/fernlow', projectPath: 'C:\\Sites\\fernlow' };
const folder = { kind: 'folder', id, projectName: 'blog', projectPath: '/Users/me/Sites/blog' };

test('every offer, notice and outcome passes and comes back equal', () => {
  for (const offer of [download, existing, folder]) {
    assert.deepEqual(parseDeepLinkOffer(offer), offer);
    assert.deepEqual(parseDeepLinkMessage({ kind: 'offer', offer }), { kind: 'offer', offer });
  }
  for (const reason of DEEP_LINK_REJECTIONS) {
    const message = { kind: 'notice', notice: { kind: 'rejected', reason } };
    assert.deepEqual(parseDeepLinkMessage(message), message);
  }
  for (const kind of ['queued', 'replaced', 'cooldown', 'notProject', 'noRoom']) {
    assert.deepEqual(parseDeepLinkMessage({ kind: 'notice', notice: { kind } }), { kind: 'notice', notice: { kind } });
  }
  assert.deepEqual(parseDeepLinkMessage({ kind: 'notice', notice: { kind: 'unknownHost', host: 'git.example.com' } }), {
    kind: 'notice',
    notice: { kind: 'unknownHost', host: 'git.example.com' },
  });
  for (const reason of DEEP_LINK_FAILURES) {
    assert.deepEqual(parseDeepLinkOutcome({ kind: 'failed', reason }), { kind: 'failed', reason });
  }
  const opened = { kind: 'opened', choice: { kind: 'astro', projectPath: '/Users/me/Sites/blog' }, page: { kind: 'route', route: '/about' } };
  assert.deepEqual(parseDeepLinkOutcome(opened), opened);
  assert.deepEqual(parseDeepLinkOutcome({ kind: 'canceled' }), { kind: 'canceled' });
  assert.deepEqual(parseDeepLinkOutcome({ kind: 'stale' }), { kind: 'stale' });
  assert.deepEqual(parseProjectOpenLink({ kind: 'none' }), { kind: 'none' });
  assert.deepEqual(parseProjectOpenLink({ kind: 'link', link: 'stacki://open?repo=x' }), { kind: 'link', link: 'stacki://open?repo=x' });
});

test('the channels take an id and an answer, a page, or nothing', () => {
  assert.deepEqual(parseIpcPayload('deepLink:answer', { id, answer: 'open' }), { id, answer: 'open' });
  assert.deepEqual(parseIpcPayload('deepLink:answer', { id, answer: 'cancel' }), { id, answer: 'cancel' });
  assert.equal(parseIpcPayload('deepLink:take', undefined), undefined);
  assert.deepEqual(parseIpcPayload('deepLink:projectLink', {}), {});
  assert.deepEqual(parseIpcPayload('deepLink:projectLink', { page: '/about' }), { page: '/about' });
  assert.throws(() => parseIpcPayload('deepLink:answer', { id, answer: 'clone' }), /unknown value/);
  assert.throws(() => parseIpcPayload('deepLink:answer', { id: 'abc', answer: 'open' }), /32 hex/);
  assert.throws(() => parseIpcPayload('deepLink:answer', { id: id.toUpperCase(), answer: 'open' }), /32 hex/);
  assert.throws(() => parseIpcPayload('deepLink:take', { id }), /Expected no payload/);
  assert.throws(() => parseIpcPayload('deepLink:projectLink', { page: 42 }), /Expected string/);
});

test('malformed shapes are refused', () => {
  assert.throws(() => parseDeepLinkOffer({ ...download, kind: 'clone' }), /unknown value/);
  assert.throws(() => parseDeepLinkOffer({ ...download, destination: 'Documents/Stacki/fernlow' }), /absolute/);
  assert.throws(() => parseDeepLinkOffer({ ...download, projectName: '' }), /non-empty/);
  assert.throws(() => parseDeepLinkOffer({ ...download, host: 'h'.repeat(DEEP_LINK_CHANNEL_LIMITS.labelCharsMax + 1) }), /exceeds limit/);
  assert.throws(() => parseDeepLinkOffer({ ...folder, id: 'x' }), /32 hex/);
  assert.throws(() => parseDeepLinkMessage({ kind: 'notice', notice: { kind: 'rejected', reason: 'bored' } }), /unknown value/);
  assert.throws(() => parseDeepLinkMessage({ kind: 'notice', notice: { kind: 'unknownHost' } }), /Expected string/);
  assert.throws(() => parseDeepLinkMessage({ kind: 'run' }), /unknown value/);
  assert.throws(() => parseDeepLinkOutcome({ kind: 'failed', reason: 'exploded' }), /unknown value/);
  assert.throws(() => parseDeepLinkOutcome({ kind: 'opened', choice: { kind: 'astro', projectPath: 'relative' } }), /absolute/);
  assert.throws(
    () => parseDeepLinkOutcome({ kind: 'opened', choice: { kind: 'astro', projectPath: '/x' }, page: { kind: 'route', route: '../x' } }),
    /not a page/,
  );
  assert.throws(
    () => parseDeepLinkOutcome({ kind: 'opened', choice: { kind: 'astro', projectPath: '/x' }, page: { kind: 'file', name: '/about' } }),
    /does not match/,
  );
  assert.throws(() => parseProjectOpenLink({ kind: 'link', link: 'https://example.com' }), /stacki:\/\/open/);
  const notice = { kind: 'notice', notice: { kind: 'queued' } };
  assert.equal(parseDeepLinkMessages([notice, notice]).length, 2);
  assert.throws(() => parseDeepLinkMessages([notice, notice, notice]), /exceeds limit/);
});
