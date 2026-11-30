// Goal: the gh version reader is strict and total. A version it reads is exact, anything else is unknown (never "old"),
// and the multi-account boundary sits exactly at 2.40.0.
// Method: feed known-good output and each known-bad shape to the pure parser, then compare versions on both sides of
// the boundary. No process starts and no real gh is read.
import assert from 'node:assert/strict';
import test from 'node:test';
import { GITHUB_CLI_MULTI_ACCOUNT_VERSION, githubCLITooOld, parseGitHubCLIVersion } from '#dist/electron/project/githubCliVersion.js';

test('the minimum is the release that introduced multiple accounts', () => {
  assert.deepEqual(GITHUB_CLI_MULTI_ACCOUNT_VERSION, { major: 2, minor: 40, patch: 0 });
});

test('real gh output is read', () => {
  assert.deepEqual(parseGitHubCLIVersion('gh version 2.97.0 (2026-07-31)\nhttps://github.com/cli/cli/releases/tag/v2.97.0\n'), {
    major: 2,
    minor: 97,
    patch: 0,
  });
  assert.deepEqual(parseGitHubCLIVersion('gh version 2.39.1 (2023-12-13)'), { major: 2, minor: 39, patch: 1 });
  assert.deepEqual(parseGitHubCLIVersion('gh version 2.40.0\r\n'), { major: 2, minor: 40, patch: 0 });
});

test('anything else is unknown, never old', () => {
  const unreadable = [
    '',
    '\n',
    'gh',
    'gh version',
    'gh version abc',
    'gh version 2',
    'gh version 2.4',
    'gh version 2.4.x',
    'gh version -2.40.0',
    'gh version 2.40.0.1',
    'gh version 99999.0.0',
    'something gh version 2.40.0',
    'First line is noise\ngh version 2.40.0',
    'GH VERSION 2.40.0',
    'gh version 1e3.0.0',
  ];
  for (const output of unreadable) {
    assert.equal(parseGitHubCLIVersion(output), undefined, JSON.stringify(output));
  }
});

test('output beyond the bound is unknown even when it starts like a version', () => {
  assert.equal(parseGitHubCLIVersion('gh version 2.40.0\n' + 'x'.repeat(5000)), undefined);
  assert.notEqual(parseGitHubCLIVersion('gh version 2.40.0\n' + 'x'.repeat(100)), undefined);
});

test('the boundary sits exactly at 2.40.0', () => {
  assert.equal(githubCLITooOld({ major: 2, minor: 39, patch: 9999 }), true);
  assert.equal(githubCLITooOld({ major: 2, minor: 40, patch: 0 }), false);
  assert.equal(githubCLITooOld({ major: 2, minor: 40, patch: 1 }), false);
  assert.equal(githubCLITooOld({ major: 2, minor: 41, patch: 0 }), false);
  assert.equal(githubCLITooOld({ major: 1, minor: 99, patch: 99 }), true);
  assert.equal(githubCLITooOld({ major: 3, minor: 0, patch: 0 }), false);
  assert.equal(githubCLITooOld({ major: 0, minor: 0, patch: 0 }), true);
});
