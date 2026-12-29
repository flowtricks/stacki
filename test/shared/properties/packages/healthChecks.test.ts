// Goal: the health detail lists Astro, package updates and the security check each with its own state and its own
// last-run time, so a security check that was turned on always has a visible answer; the summary pill's counts agree
// with the lines and say "all good" only when both online checks ran and found nothing.
// Method: one healthy state, changed one fact at a time (security off, on and never run, on with no issues, on with
// issues, on but failed; updates checked at another time; a newer Astro; Node.js too old), passed through the pure
// functions and read back.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { healthChecks, healthSummary } from '#dist/shared/properties/packages/healthChecks.js';
import { toDigest } from '#dist/shared/core/brand.js';
import type { Advisory, PackageRow, PackagesState } from '#dist/shared/properties/packages/packagesContract.js';

type Overrides<T> = { readonly [K in keyof T]?: T[K] };

const UPDATES_AT = 1_700_000_000_000;
const SECURITY_AT = 1_700_000_500_000;

const row = (name: string, fields: Overrides<PackageRow> = {}): PackageRow => ({
  name,
  section: 'dependencies',
  wanted: '^1.0.0',
  installed: '1.0.0',
  source: 'registry',
  group: 'site',
  glossary: undefined,
  description: undefined,
  uses: [],
  useFiles: [],
  useFilesMore: 0,
  parts: [],
  warnings: [],
  latest: { kind: 'not-checked' },
  integration: false,
  ...fields,
});

const advisory = (fields: Overrides<Advisory> = {}): Advisory => ({
  id: 1,
  package: 'sharp',
  version: '1.0.0',
  title: 'A problem',
  severity: 'high',
  range: '<1.1.0',
  direct: true,
  fixKnown: true,
  ...fields,
});

function state(online: Overrides<PackagesState['online']> = {}, fields: Overrides<PackagesState> = {}): PackagesState {
  return {
    revision: toDigest('a'.repeat(64)),
    manifest: 'read',
    manager: {
      manager: 'npm',
      source: 'lockfile',
      lockfile: 'package-lock.json',
      lockRead: 'read',
      conflicts: [],
      workspace: false,
      installed: true,
      toolVersion: '10.9.9',
    },
    node: { installed: '22.23.4', astroNeeds: '>=22.12.0' },
    astro: { installed: '7.4.13', wanted: '^7.4.13', latest: undefined },
    packages: [row('astro', { installed: '7.4.13' }), row('sharp')],
    packagesMore: 0,
    block: undefined,
    packageFiles: 'clean',
    cloudflare: undefined,
    online: {
      updates: 'unasked',
      security: 'unasked',
      updatesCheckedAt: undefined,
      updatesFailed: false,
      securityCheckedAt: undefined,
      securityFailed: false,
      advisories: [],
      advisoriesMore: 0,
      securitySkipped: 0,
      ...online,
    },
    usesComplete: true,
    canRun: true,
    ...fields,
  };
}

test('security off: its line says off, and the pill never says all good', () => {
  const checks = healthChecks(state());
  assert.deepEqual(checks.security.check, { kind: 'off' });
  assert.deepEqual(checks.updates.check, { kind: 'off' });
  const summary = healthSummary(checks);
  assert.equal(summary.tone, 'calm');
  assert.equal(summary.allChecked, false);
});

test('security on but never run: unchecked, not off and not clear', () => {
  const checks = healthChecks(state({ security: 'allowed' }));
  assert.deepEqual(checks.security.check, { kind: 'unchecked' });
  assert.equal(checks.security.count, 0);
});

test('security on with no issues: done at its own time, separate from updates', () => {
  const checks = healthChecks(state({ updates: 'allowed', security: 'allowed', updatesCheckedAt: UPDATES_AT, securityCheckedAt: SECURITY_AT }));
  assert.deepEqual(checks.security.check, { kind: 'done', at: SECURITY_AT });
  assert.deepEqual(checks.updates.check, { kind: 'done', at: UPDATES_AT });
  assert.equal(checks.security.count, 0);
  const summary = healthSummary(checks);
  assert.equal(summary.allChecked, true);
  assert.equal(summary.tone, 'calm');
});

test('security on with issues: counted, direct ones told apart, the pill is a problem', () => {
  const checks = healthChecks(
    state({ security: 'allowed', securityCheckedAt: SECURITY_AT, advisories: [advisory(), advisory({ id: 2, direct: false })], advisoriesMore: 1 }),
  );
  assert.equal(checks.security.count, 3);
  assert.equal(checks.security.direct, 1);
  const summary = healthSummary(checks);
  assert.equal(summary.security, 3);
  assert.equal(summary.tone, 'problem');
});

test('security on but the check failed: failed, keeping the last good time, and no stale count', () => {
  const checks = healthChecks(state({ security: 'allowed', securityCheckedAt: SECURITY_AT, securityFailed: true, advisories: [advisory()] }));
  assert.deepEqual(checks.security.check, { kind: 'failed', at: SECURITY_AT });
  assert.equal(checks.security.count, 0);
  assert.equal(healthSummary(checks).allChecked, false);
});

test('updates: counted only once checked; a newer Astro is its own line and counts once', () => {
  const unchecked = healthChecks(
    state({}, { packages: [row('astro'), row('sharp', { latest: { kind: 'checked', version: '2.0.0', update: 'major', deprecated: false } })] }),
  );
  assert.equal(unchecked.updates.major, 0);
  const checks = healthChecks(
    state(
      { updates: 'allowed', updatesCheckedAt: UPDATES_AT },
      {
        astro: { installed: '7.4.13', wanted: '^7.4.13', latest: '7.5.0' },
        packages: [
          row('astro', { installed: '7.4.13', latest: { kind: 'checked', version: '7.5.0', update: 'small', deprecated: false } }),
          row('sharp', { latest: { kind: 'checked', version: '2.0.0', update: 'major', deprecated: false } }),
        ],
      },
    ),
  );
  assert.deepEqual(checks.astro, {
    kind: 'installed',
    installed: '7.4.13',
    check: { kind: 'done', at: UPDATES_AT },
    newer: { version: '7.5.0', major: false },
  });
  assert.equal(checks.updates.major, 1);
  assert.equal(checks.updates.small, 0);
  const summary = healthSummary(checks);
  assert.equal(summary.updates, 2);
  assert.equal(summary.tone, 'update');
});

test('updates failed: failed, with the last good time', () => {
  const checks = healthChecks(state({ updates: 'allowed', updatesCheckedAt: UPDATES_AT, updatesFailed: true }));
  assert.deepEqual(checks.updates.check, { kind: 'failed', at: UPDATES_AT });
});

test('problems: Node.js too old is listed and counted; check rows never repeat as problems', () => {
  const checks = healthChecks(state({}, { node: { installed: '20.11.0', astroNeeds: '>=22.12.0' } }));
  assert.deepEqual(
    checks.problems.map((each) => each.kind),
    ['node-old'],
  );
  assert.equal(healthSummary(checks).problems, 1);
});

test('Astro missing is the Astro line, and a problem', () => {
  const checks = healthChecks(state({}, { astro: { installed: undefined, wanted: undefined, latest: undefined }, packages: [] }));
  assert.deepEqual(checks.astro, { kind: 'missing' });
  assert.equal(
    checks.problems.some((each) => each.kind === 'astro-missing'),
    false,
  );
  assert.equal(healthSummary(checks).problems, 1);
});
