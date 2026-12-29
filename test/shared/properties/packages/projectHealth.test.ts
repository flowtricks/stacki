// Goal: "Project health" says one calm line only when nothing needs a look, never calls anything up to date that was
// not checked, and puts security first, then what stops the site running (Node.js, Astro, the package manager),
// then optional updates, then quiet offers. Method: one healthy state, changed one fact at a time across the matrix
// (Node.js missing, too old for Astro's engines range, a range it meets, an unreadable range; Astro installed,
// missing, behind by a small or a major step; lockfile conflicts, none, not installed; updates and security not
// allowed, allowed but unchecked, failed, found), each passed through the pure function and its rows read back.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { healthTone, projectHealth } from '#dist/shared/properties/packages/projectHealth.js';
import { toDigest } from '#dist/shared/core/brand.js';
import type { Advisory, PackageRow, PackagesState } from '#dist/shared/properties/packages/packagesContract.js';

/** A fixture's fields to replace: any of the type's own, each optional. */
type Overrides<T> = { readonly [K in keyof T]?: T[K] };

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

function state(fields: Overrides<PackagesState> = {}): PackagesState {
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
    },
    usesComplete: true,
    canRun: true,
    ...fields,
  };
}

const checked = (fields: Overrides<PackagesState['online']> = {}): PackagesState['online'] => ({
  ...state().online,
  updates: 'allowed',
  security: 'allowed',
  updatesCheckedAt: 1_700_000_000_000,
  securityCheckedAt: 1_700_000_000_000,
  ...fields,
});

const kinds = (value: PackagesState) => projectHealth(value).rows.map((each) => each.kind);

test('nothing checked online: a calm line that claims no more than was read, and the offers', () => {
  const health = projectHealth(state());
  assert.equal(health.calm, 'nothing-found');
  assert.deepEqual(kinds(state()), ['updates-unchecked', 'security-unchecked']);
  assert.ok(health.rows.every((each) => healthTone(each) === 'offer'));
});

test('everything checked and current: "Everything is up to date" and no rows', () => {
  const value = state({ online: checked(), astro: { installed: '7.4.13', wanted: '^7.4.13', latest: '7.4.13' } });
  assert.deepEqual(projectHealth(value), { calm: 'up-to-date', rows: [] });
});

test('Node.js: missing, too old for Astro, new enough, or unknown', () => {
  assert.deepEqual(kinds(state({ node: { installed: undefined, astroNeeds: '>=22.12.0' } })).slice(0, 1), ['node-missing']);
  const old = projectHealth(state({ node: { installed: '20.11.0', astroNeeds: '^20.19.5 || >=22.12.0' } }));
  assert.equal(old.calm, undefined);
  assert.deepEqual(old.rows[0], { kind: 'node-old', installed: '20.11.0', needs: '^20.19.5 || >=22.12.0', lowest: '20.19.5' });
  assert.ok(!kinds(state({ node: { installed: '22.12.0', astroNeeds: '>=22.12.0' } })).includes('node-old'));
  assert.ok(!kinds(state({ node: { installed: '22.0.0', astroNeeds: 'whatever' } })).includes('node-old'), 'an unreadable range is not a problem');
  assert.ok(!kinds(state({ node: { installed: '18.0.0', astroNeeds: undefined } })).includes('node-old'), 'no stated need is not a problem');
});

test('Astro: missing once packages are installed, and a newer version said plainly with its size', () => {
  assert.ok(kinds(state({ astro: { installed: undefined, wanted: '^7', latest: undefined } })).includes('astro-missing'));
  const notInstalled = state({ astro: { installed: undefined, wanted: '^7', latest: undefined }, manager: { ...state().manager, installed: false } });
  assert.ok(!kinds(notInstalled).includes('astro-missing'), 'nothing is installed yet: the manager row says so instead');
  assert.ok(kinds(notInstalled).includes('manager-not-installed'));
  const small = projectHealth(state({ online: checked(), astro: { installed: '7.4.13', wanted: '^7', latest: '7.5.0' } }));
  assert.deepEqual(small.rows, [{ kind: 'astro-update', installed: '7.4.13', latest: '7.5.0', major: false }]);
  assert.equal(healthTone(small.rows[0] ?? { kind: 'updates-unchecked' }), 'update');
  const major = projectHealth(state({ online: checked(), astro: { installed: '7.4.13', wanted: '^7', latest: '8.0.1' } }));
  assert.deepEqual(major.rows, [{ kind: 'astro-update', installed: '7.4.13', latest: '8.0.1', major: true }]);
  const stale = projectHealth(state({ astro: { installed: '7.4.13', wanted: '^7', latest: '8.0.1' } }));
  assert.ok(!stale.rows.some((each) => each.kind === 'astro-update'), 'not shown when updates are not allowed');
});

test('the package manager: missing tool, conflicting lockfiles, no lockfile, other manager', () => {
  assert.ok(kinds(state({ manager: { ...state().manager, toolVersion: undefined } })).includes('manager-missing'));
  assert.ok(kinds(state({ manager: { ...state().manager, conflicts: ['pnpm'] } })).includes('manager-conflict'));
  assert.ok(kinds(state({ manager: { ...state().manager, lockfile: undefined } })).includes('manager-no-lockfile'));
  const conflictAndNoLock = kinds(state({ manager: { ...state().manager, lockfile: undefined, conflicts: ['yarn'] } }));
  assert.ok(conflictAndNoLock.includes('manager-conflict'));
  assert.ok(!conflictAndNoLock.includes('manager-no-lockfile'), 'one row for one cause');
  const bun = { ...state().manager, manager: 'bun', lockfile: 'bun.lock', toolVersion: '1.2.23' } as const;
  const oldBun = projectHealth(state({ block: 'tool-old', manager: bun }));
  assert.deepEqual(oldBun.rows[0], { kind: 'manager-old', manager: 'bun', installed: '1.2.23' });
  assert.equal(oldBun.calm, undefined, 'a Bun too old to change packages is said, not passed over');
  assert.ok(!kinds(state({ manager: { ...bun, toolVersion: '1.5.0' } })).includes('changes-other-manager'), 'Bun is not look only');
  const yarn = projectHealth(state({ block: 'other-manager', manager: { ...state().manager, manager: 'yarn', lockfile: 'yarn.lock' } }));
  assert.equal(yarn.calm, 'nothing-found', 'a manager Stacki only looks at is an offer, not a problem');
  assert.ok(yarn.rows.some((each) => each.kind === 'changes-other-manager'));
});

test('updates: counted by size beside Astro, failed checks said, and Astro not counted twice', () => {
  const packages = [
    row('astro', { installed: '7.4.13', latest: { kind: 'checked', version: '7.5.0', update: 'small', deprecated: false } }),
    row('sharp', { latest: { kind: 'checked', version: '1.1.0', update: 'small', deprecated: false } }),
    row('react', { latest: { kind: 'checked', version: '2.0.0', update: 'major', deprecated: false } }),
    row('local', { source: 'local', latest: { kind: 'private' } }),
  ];
  const health = projectHealth(state({ packages, online: checked(), astro: { installed: '7.4.13', wanted: '^7', latest: '7.5.0' } }));
  assert.deepEqual(
    health.rows.map((each) => each.kind),
    ['astro-update', 'updates'],
  );
  assert.deepEqual(health.rows[1], { kind: 'updates', small: 1, major: 1 });
  assert.deepEqual(kinds(state({ online: checked({ updatesFailed: true }) })), ['updates-failed']);
});

test('security comes first, counted whole, direct or not; failure and off are said', () => {
  const advisory = (fields: Overrides<Advisory>): Advisory => ({
    id: 1,
    package: 'sharp',
    version: '1.0.0',
    title: 'x',
    severity: 'high',
    range: '<1.1.0',
    direct: true,
    fixKnown: true,
    ...fields,
  });
  const value = state({
    node: { installed: '18.0.0', astroNeeds: '>=22.12.0' },
    online: checked({ advisories: [advisory({}), advisory({ id: 2, package: 'tar', direct: false, severity: 'low' })], advisoriesMore: 3 }),
  });
  const health = projectHealth(value);
  assert.deepEqual(health.rows[0], { kind: 'security', count: 5, direct: 1, severe: 1 });
  assert.equal(health.rows[1]?.kind, 'node-old');
  assert.deepEqual(kinds(state({ online: checked({ securityFailed: true }) })), ['security-failed']);
  assert.ok(kinds(state({ online: { ...checked(), security: 'declined' } })).includes('security-unchecked'));
});

test('package warnings other than "not installed" make one row', () => {
  const packages = [row('a', { warnings: [{ kind: 'peer-missing', peer: 'react', range: '^18' }] }), row('b', { warnings: [{ kind: 'not-installed' }] })];
  const health = projectHealth(state({ packages }));
  assert.ok(health.rows.some((each) => each.kind === 'package-warnings' && each.count === 1));
});
