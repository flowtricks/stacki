// Goal: the opt-in to Claude API billing (electron/handlers/ai/claudeBillingStore.ts) is a state machine with one
// safe default and one way in. Subscription is what a computer with no saved choice does; pay-per-use needs a key that
// parses AND a request that carries the confirmation; the choice survives a restart only as a value this computer's
// encryption sealed; removing the key and switching back each return to the subscription at once. The key is never in
// the file in the clear, never in what the renderer is told, and a file that was edited, copied or damaged cannot turn
// billing on.
// Methodology: the real store over a temporary folder with a stand-in for the operating system's encryption (a
// reversible scramble, so a plain-text key in the file would be caught), driven through `apply` with the same request
// objects the channel parses. Negative space throughout: bad keys, missing keys, unavailable encryption, tampered,
// oversized and foreign files, and an environment variable that holds a key. Every key is made up.
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { test } from 'node:test';
import { ClaudeBillingStore, type ClaudeBillingCrypt } from '#dist/electron/handlers/ai/claudeBillingStore.js';
import { BILLING_ACKNOWLEDGEMENT, type ClaudeBillingRequest } from '#dist/shared/ipc/claudeBillingChannel.js';

const KEY = 'sk-ant-api03-the-persons-own-made-up-key';
const OTHER_KEY = 'sk-ant-api03-a-second-made-up-key-0000';
const enable = (key?: string): ClaudeBillingRequest =>
  key === undefined ? { kind: 'enable', acknowledgement: BILLING_ACKNOWLEDGEMENT } : { kind: 'enable', acknowledgement: BILLING_ACKNOWLEDGEMENT, key };

/** A reversible scramble standing in for the keychain: anything stored through it is unreadable as plain text. */
function crypt(options: { readonly available: () => boolean } = { available: () => true }): ClaudeBillingCrypt {
  return {
    available: options.available,
    encrypt: (text) => Buffer.from(Buffer.from(text, 'utf8').map((byte) => byte ^ 0x5a)),
    decrypt: (data) => Buffer.from(data.map((byte) => byte ^ 0x5a)).toString('utf8'),
  };
}

function world(context: { after: (run: () => void) => void }, cryptography: ClaudeBillingCrypt = crypt()) {
  const folder = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-claude-billing-')));
  context.after(() => fs.rmSync(folder, { recursive: true, force: true }));
  const file = path.join(folder, 'claude-billing.json');
  const open = () => new ClaudeBillingStore(cryptography, () => folder);
  return { folder, file, open, store: open() };
}

test('the default is the subscription, with no key, and reading changes nothing', (context) => {
  const it = world(context);
  assert.deepEqual(it.store.state(), { kind: 'subscription', key: 'none' });
  assert.deepEqual(it.store.current(), { kind: 'subscription' });
  assert.deepEqual(it.store.apply({ kind: 'read' }), { ok: true, value: { kind: 'subscription', key: 'none' } });
  assert.equal(fs.existsSync(it.file), false, 'nothing was written');
});

test('an environment variable holding a key never turns it on: nothing but a saved, confirmed choice does', (context) => {
  const it = world(context);
  const before = { ...process.env };
  process.env['ANTHROPIC_API_KEY'] = KEY;
  context.after(() => {
    delete process.env['ANTHROPIC_API_KEY'];
    Object.assign(process.env, before);
  });
  const fresh = it.open();
  assert.deepEqual(fresh.state(), { kind: 'subscription', key: 'none' });
  assert.deepEqual(fresh.current(), { kind: 'subscription' });
});

test('enabling with a key turns it on and saves it sealed; the renderer is told the state and never the key', (context) => {
  const it = world(context);
  const reply = it.store.apply(enable(` ${KEY}\n`));
  assert.deepEqual(reply, { ok: true, value: { kind: 'api-key' } });
  assert.equal(JSON.stringify(reply).includes(KEY), false);
  assert.equal(JSON.stringify(it.store.state()).includes('sk-ant'), false);
  const current = it.store.current();
  assert.ok(current.kind === 'api-key');
  assert.equal(current.key, KEY);
  const onDisk = fs.readFileSync(it.file, 'utf8');
  assert.equal(onDisk.includes(KEY), false, 'not in the clear');
  assert.equal(onDisk.includes('sk-ant'), false, 'not even its prefix');
  assert.equal(onDisk.includes('api-key'), false, 'nor the choice');
  if (process.platform !== 'win32') {
    assert.equal(fs.statSync(it.file).mode & 0o077, 0, 'owner-only');
  }
  assert.deepEqual(fs.readdirSync(it.folder), ['claude-billing.json'], 'no temporary file is left');
});

test('the choice survives a restart, and switching back keeps the key without using it', (context) => {
  const it = world(context);
  it.store.apply(enable(KEY));
  assert.deepEqual(it.open().state(), { kind: 'api-key' });
  assert.deepEqual(it.store.apply({ kind: 'disable' }), { ok: true, value: { kind: 'subscription', key: 'saved' } });
  assert.deepEqual(it.store.current(), { kind: 'subscription' });
  const restarted = it.open();
  assert.deepEqual(restarted.state(), { kind: 'subscription', key: 'saved' });
  assert.deepEqual(restarted.current(), { kind: 'subscription' }, 'a saved key alone bills nothing');
  // Turning it on again uses the saved key, and only with the confirmation.
  assert.deepEqual(restarted.apply(enable()), { ok: true, value: { kind: 'api-key' } });
  const current = restarted.current();
  assert.ok(current.kind === 'api-key' && current.key === KEY);
});

test('a new key replaces the old one', (context) => {
  const it = world(context);
  it.store.apply(enable(KEY));
  it.store.apply(enable(OTHER_KEY));
  const current = it.open().current();
  assert.ok(current.kind === 'api-key' && current.key === OTHER_KEY);
});

test('removing the key deletes it and returns to the subscription, for good', (context) => {
  const it = world(context);
  it.store.apply(enable(KEY));
  assert.deepEqual(it.store.apply({ kind: 'remove' }), { ok: true, value: { kind: 'subscription', key: 'none' } });
  assert.equal(fs.existsSync(it.file), false);
  assert.deepEqual(it.store.current(), { kind: 'subscription' });
  assert.deepEqual(it.open().state(), { kind: 'subscription', key: 'none' });
  // Removing again, or disabling with nothing saved, is not an error.
  assert.deepEqual(it.store.apply({ kind: 'remove' }), { ok: true, value: { kind: 'subscription', key: 'none' } });
  assert.deepEqual(it.store.apply({ kind: 'disable' }), { ok: true, value: { kind: 'subscription', key: 'none' } });
});

test('enabling refuses what is not a key, with no key saved, or without working encryption, and changes nothing', (context) => {
  const it = world(context);
  for (const key of ['', '   ', 'hello', 'sk-proj-' + 'a'.repeat(40), 'sk-ant-oat01-' + 'a'.repeat(40), 'sk-ant-short', `${KEY}\n${KEY}`]) {
    assert.deepEqual(it.store.apply(enable(key)), { ok: false, error: 'bad-key' }, JSON.stringify(key));
  }
  assert.deepEqual(it.store.apply(enable()), { ok: false, error: 'no-key' });
  assert.deepEqual(it.store.current(), { kind: 'subscription' });
  assert.equal(fs.existsSync(it.file), false, 'nothing was written by a refusal');
  const without = world(context, crypt({ available: () => false }));
  assert.deepEqual(without.store.apply(enable(KEY)), { ok: false, error: 'unavailable' });
  assert.deepEqual(without.store.state(), { kind: 'unavailable' });
  assert.deepEqual(without.store.current(), { kind: 'subscription' });
  assert.equal(fs.existsSync(without.file), false, 'without encryption no key is kept');
});

test('a file that was edited, copied from elsewhere, damaged or oversized cannot turn billing on', (context) => {
  const it = world(context);
  it.store.apply(enable(KEY));
  const sealed = fs.readFileSync(it.file, 'utf8');
  const cases: ReadonlyArray<readonly [string, string]> = [
    ['plain choice and key in the file', JSON.stringify({ version: 1, key: KEY, choice: 'api-key' })],
    ['plain sealed field', JSON.stringify({ version: 1, sealed: JSON.stringify({ version: 1, key: KEY, choice: 'api-key' }) })],
    ['wrong version', sealed.replace('"version":1', '"version":2')],
    ['not JSON', '{not json'],
    ['an array', '[]'],
    ['sealed value of another computer', JSON.stringify({ version: 1, sealed: Buffer.from('not what this keychain sealed').toString('base64') })],
    ['oversized', ' '.repeat(40_000) + sealed],
  ];
  for (const [label, body] of cases) {
    fs.writeFileSync(it.file, body);
    const fresh = it.open();
    assert.deepEqual(fresh.current(), { kind: 'subscription' }, label);
    assert.notDeepEqual(fresh.state(), { kind: 'api-key' }, label);
  }
  // A sealed payload with a bad key or a choice that is not one of the two is refused too.
  for (const inner of [
    { version: 1, key: 'sk-proj-nope', choice: 'api-key' },
    { version: 1, key: KEY, choice: 'yes' },
    { version: 2, key: KEY, choice: 'api-key' },
    { key: KEY },
  ]) {
    const body = JSON.stringify({ version: 1, sealed: crypt().encrypt(JSON.stringify(inner)).toString('base64') });
    fs.writeFileSync(it.file, body);
    assert.deepEqual(it.open().current(), { kind: 'subscription' }, JSON.stringify(inner));
  }
});

test('losing the encryption later (a locked keychain) falls back to the subscription and keeps nothing readable', (context) => {
  let available = true;
  const it = world(context, crypt({ available: () => available }));
  it.store.apply(enable(KEY));
  available = false;
  const locked = it.open();
  assert.deepEqual(locked.state(), { kind: 'unavailable' });
  assert.deepEqual(locked.current(), { kind: 'subscription' });
});

test('a write that fails is reported and leaves the choice as it was', (context) => {
  const it = world(context);
  it.store.apply(enable(KEY));
  // A folder where the file's temporary copy must go makes the next save fail.
  fs.rmSync(it.folder, { recursive: true, force: true });
  fs.writeFileSync(it.folder, 'a file where the folder should be');
  context.after(() => fs.rmSync(it.folder, { force: true }));
  const failed = it.open().apply(enable(OTHER_KEY));
  assert.deepEqual(failed, { ok: false, error: 'save-failed' });
  assert.deepEqual(it.open().current(), { kind: 'subscription' });
});
