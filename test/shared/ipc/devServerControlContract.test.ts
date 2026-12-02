// Goal: the preview restart contract (shared/ipc/devServerControl.ts) is parsed at both ends: what main reports about
// a project change, what the renderer asks for, and what main answers. Known-good shapes pass; every bad shape, and a
// value past a bound, is refused.
// Method: the pure parsers over tables of good and bad values.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseDevProjectChange, parseDevRestartReply, parseDevRestartRequest } from '#dist/shared/ipc/devServerControl.js';

test('project changes: triggers, installs and activity pass', () => {
  assert.deepEqual(parseDevProjectChange({ kind: 'activity' }), { kind: 'activity' });
  assert.deepEqual(parseDevProjectChange({ kind: 'install', state: 'begun' }), { kind: 'install', state: 'begun' });
  assert.deepEqual(parseDevProjectChange({ kind: 'install', state: 'ended' }), { kind: 'install', state: 'ended' });
  assert.deepEqual(parseDevProjectChange({ kind: 'trigger', triggers: ['astro-config'], atMs: 1_700_000_000_000 }), {
    kind: 'trigger',
    triggers: ['astro-config'],
    atMs: 1_700_000_000_000,
  });
  const all = parseDevProjectChange({ kind: 'trigger', triggers: ['dependencies', 'astro-config', 'typescript-config'], atMs: 5 });
  assert.equal(all.kind, 'trigger');
  assert.deepEqual(all.kind === 'trigger' ? all.triggers : [], ['dependencies', 'astro-config', 'typescript-config']);
});

test('project changes: every other shape is refused', () => {
  for (const bad of [
    undefined,
    JSON.parse('null'),
    'trigger',
    {},
    { kind: 'restart' },
    { kind: 'install' },
    { kind: 'install', state: 'running' },
    { kind: 'trigger', atMs: 5 },
    { kind: 'trigger', triggers: [], atMs: 5 },
    { kind: 'trigger', triggers: 'astro-config', atMs: 5 },
    { kind: 'trigger', triggers: ['env'], atMs: 5 },
    { kind: 'trigger', triggers: ['astro-config', 'astro-config'], atMs: 5 },
    { kind: 'trigger', triggers: ['astro-config', 'typescript-config', 'dependencies', 'astro-config'], atMs: 5 },
    { kind: 'trigger', triggers: ['astro-config'] },
    { kind: 'trigger', triggers: ['astro-config'], atMs: 0 },
    { kind: 'trigger', triggers: ['astro-config'], atMs: -1 },
    { kind: 'trigger', triggers: ['astro-config'], atMs: 1.5 },
    { kind: 'trigger', triggers: ['astro-config'], atMs: Number.MAX_SAFE_INTEGER + 2 },
    { kind: 'trigger', triggers: ['astro-config'], atMs: '5' },
  ]) {
    assert.throws(() => parseDevProjectChange(bad), `${JSON.stringify(bad)} is refused`);
  }
});

test('restart requests: asked, and auto with the time of the change', () => {
  assert.deepEqual(parseDevRestartRequest({ projectPath: '/site', reason: 'asked' }), { projectPath: '/site', reason: 'asked' });
  assert.deepEqual(parseDevRestartRequest({ projectPath: '/site', reason: 'auto', changedAtMs: 42 }), {
    projectPath: '/site',
    reason: 'auto',
    changedAtMs: 42,
  });
  for (const bad of [
    undefined,
    { reason: 'asked' },
    { projectPath: '', reason: 'asked' },
    { projectPath: 5, reason: 'asked' },
    { projectPath: '/site' },
    { projectPath: '/site', reason: 'forced' },
    { projectPath: '/site', reason: 'auto' },
    { projectPath: '/site', reason: 'auto', changedAtMs: 0 },
    { projectPath: '/site', reason: 'auto', changedAtMs: 'now' },
    { projectPath: `/${'a'.repeat(100_000)}`, reason: 'asked' },
  ]) {
    assert.throws(() => parseDevRestartRequest(bad), `${JSON.stringify(bad)?.slice(0, 80)} is refused`);
  }
});

test('restart replies: restarted with an http address, current, and the four refusals', () => {
  assert.deepEqual(parseDevRestartReply({ ok: true, value: { kind: 'restarted', url: 'http://127.0.0.1:4321' } }), {
    ok: true,
    value: { kind: 'restarted', url: 'http://127.0.0.1:4321' },
  });
  assert.deepEqual(parseDevRestartReply({ ok: true, value: { kind: 'current' } }), { ok: true, value: { kind: 'current' } });
  for (const refusal of ['no-server', 'external', 'busy', 'failed']) {
    assert.deepEqual(parseDevRestartReply({ ok: false, error: refusal }), { ok: false, error: refusal });
  }
  for (const bad of [
    undefined,
    {},
    { ok: 'yes' },
    { ok: false, error: 'crashed' },
    { ok: true },
    { ok: true, value: { kind: 'started' } },
    { ok: true, value: { kind: 'restarted' } },
    { ok: true, value: { kind: 'restarted', url: 4321 } },
    { ok: true, value: { kind: 'restarted', url: 'file:///etc/hosts' } },
    { ok: true, value: { kind: 'restarted', url: 'nowhere' } },
    { ok: true, value: { kind: 'restarted', url: `http://127.0.0.1/${'a'.repeat(300)}` } },
  ]) {
    assert.throws(() => parseDevRestartReply(bad), `${JSON.stringify(bad)} is refused`);
  }
});
