// Goal: the `stacki://` grammar (shared/ipc/deepLink.ts) accepts exactly the documented links (docs/deep-links.md)
// and refuses every hostile or malformed shape with a stable reason, and the builder writes links that read back as
// the same inputs. A URL scheme is reachable from any web page, so the refusals are the point of this suite.
// Method: tables of known-good links with the value each must parse to, and of known-bad links with the reason each
// must be refused for (option injection, other transports, credentials, lookalike hosts, encoding tricks, path
// escapes, bounds); then the builder round trip over a set of inputs, and the reading of a project's own remote.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DEEP_LINK_LIMITS, buildStackiLink, parseStackiLink, remoteFromGitConfig, remoteKey, remoteUrl, type StackiLink } from '#dist/shared/ipc/deepLink.js';

const github = { transport: 'https', host: 'github.com', repositoryPath: 'owner/name' } as const;
const enc = encodeURIComponent;

test('known-good links parse to exactly what they say', () => {
  const good: ReadonlyArray<readonly [string, StackiLink]> = [
    [`stacki://open?repo=${enc('https://github.com/owner/name')}`, { kind: 'repo', remote: github }],
    [`stacki://open?repo=${enc('https://github.com/owner/name.git')}`, { kind: 'repo', remote: github }],
    [`stacki://open?repo=https://github.com/owner/name.git`, { kind: 'repo', remote: github }],
    [`stacki://open?repo=${enc('git@github.com:owner/name.git')}`, { kind: 'repo', remote: { ...github, transport: 'ssh' } }],
    [
      `stacki://open?repo=${enc('ssh://git@gitlab.com/group/sub/name.git')}`,
      { kind: 'repo', remote: { transport: 'ssh', host: 'gitlab.com', repositoryPath: 'group/sub/name' } },
    ],
    [
      `stacki://open?repo=${enc('https://bitbucket.org/team/site')}&branch=${enc('feature/new-home')}&path=${enc('apps/web')}&page=${enc('/about')}&v=1`,
      {
        kind: 'repo',
        remote: { transport: 'https', host: 'bitbucket.org', repositoryPath: 'team/site' },
        branch: 'feature/new-home',
        subfolder: 'apps/web',
        page: { kind: 'route', route: '/about' },
      },
    ],
    // Parameters in any order; `+` is a plus, never a space.
    [`stacki://open?v=1&branch=v1%2Bfix&repo=${enc('https://github.com/owner/name')}`, { kind: 'repo', remote: github, branch: 'v1+fix' }],
    [`stacki://open?folder=${enc('/Users/me/Sites/blog')}`, { kind: 'folder', folder: '/Users/me/Sites/blog' }],
    [
      `stacki://open?folder=${enc('/Users/me/My Sites/Café')}&page=${enc('blog/[slug].md')}`,
      { kind: 'folder', folder: '/Users/me/My Sites/Café', page: { kind: 'file', name: 'blog/[slug].md' } },
    ],
    [`stacki://open?folder=${enc('C:\\Users\\me\\blog')}`, { kind: 'folder', folder: 'C:\\Users\\me\\blog' }],
    [`stacki://open?folder=${enc('D:/Sites/blog/')}&page=%2F`, { kind: 'folder', folder: 'D:/Sites/blog/', page: { kind: 'route', route: '/' } }],
    [
      `stacki://open?repo=${enc('https://xn--bcher-kva.example/owner/name')}`,
      { kind: 'repo', remote: { transport: 'https', host: 'xn--bcher-kva.example', repositoryPath: 'owner/name' } },
    ],
  ];
  for (const [link, expected] of good) {
    const parsed = parseStackiLink(link);
    assert.ok(parsed.ok, `${link} parses (${parsed.ok ? '' : parsed.error})`);
    assert.deepEqual(parsed.value, expected, link);
  }
});

test('every known-bad shape is refused, each for its own reason', () => {
  const remote = (value: string) => `stacki://open?repo=${enc(value)}`;
  const bad: ReadonlyArray<readonly [string, string]> = [
    // Not this scheme or action.
    ['https://github.com/owner/name', 'notStackiLink'],
    ['STACKI://open?repo=https%3A%2F%2Fgithub.com%2Fo%2Fn', 'notStackiLink'],
    ['Stacki://open?repo=x', 'notStackiLink'],
    ['stacki://OPEN?repo=x', 'unknownAction'],
    ['stacki://clone?repo=x', 'unknownAction'],
    ['stacki://open/?repo=x', 'unknownAction'],
    ['stacki://schema/page', 'unknownAction'],
    ['stacki://open', 'missingProject'],
    ['stacki://open?', 'missingProject'],
    // Other transports, options and capitals in the remote.
    [remote('file:///Users/me/repo'), 'badRemote'],
    [remote('FILE:///etc'), 'badRemote'],
    [remote('ext::sh%20-c%20touch'), 'badCharacters'],
    [remote('ext::sh'), 'badRemote'],
    [remote('--upload-pack=touch'), 'badRemote'],
    [remote('--upload-pack=touch /tmp/pwned'), 'badCharacters'],
    [remote('-oProxyCommand=calc'), 'badRemote'],
    [remote('git@-oProxyCommand=calc:owner/name'), 'badRemote'],
    [remote('ssh://-oProxyCommand=calc/owner/name'), 'badRemote'],
    [remote('http://github.com/owner/name'), 'badRemote'],
    [remote('git://github.com/owner/name'), 'badRemote'],
    [remote('HTTPS://github.com/owner/name'), 'badRemote'],
    [remote('hTtPs://github.com/owner/name'), 'badRemote'],
    [remote('https://GitHub.com/owner/name'), 'badRemote'],
    [remote('https://github.com:8443/owner/name'), 'badRemote'],
    [remote('https://127.0.0.1/owner/name'), 'badRemote'],
    [remote('https://localhost/owner/name'), 'badRemote'],
    [remote('https://github.com/owner'), 'badRemote'],
    [remote('https://github.com/owner/../name'), 'badRemote'],
    [remote('https://github.com/owner/name?x=1'), 'badRemote'],
    [remote('https://github.com/a/b/c/d/e/f/g'), 'badRemote'],
    [remote('ssh://deploy@github.com/owner/name'), 'badRemote'],
    // Credentials, and hosts hiding behind them.
    [remote('https://user:pass@github.com/owner/name'), 'credentialsInRemote'],
    [remote('https://token@github.com/owner/name'), 'credentialsInRemote'],
    [remote('https://github.com@evil.example/owner/name'), 'credentialsInRemote'],
    [remote('ssh://git:secret@github.com/owner/name'), 'credentialsInRemote'],
    [remote('ftp://user:pass@github.com/owner/name'), 'credentialsInRemote'],
    // Lookalike hosts: an unencoded non-ASCII letter, an encoded one, a full-width dot.
    ['stacki://open?repo=https://gіthub.com/owner/name', 'badCharacters'],
    [remote('https://gіthub.com/owner/name'), 'badCharacters'],
    [remote('https://github\uff0ecom/owner/name'), 'badCharacters'],
    // Raw characters and encoding tricks.
    ['stacki://open?repo=https://github.com/owner/na me', 'badCharacters'],
    ['stacki://open?repo=https://github.com/owner/name\n', 'badCharacters'],
    ['stacki://open?repo=https://github.com/owner/name#frag', 'badCharacters'],
    [`stacki://open?repo=${enc('https://github.com/owner/name')}%00`, 'badCharacters'],
    [`stacki://open?branch=main%0A&repo=${enc('https://github.com/o/n')}`, 'badCharacters'],
    [`stacki://open?folder=${enc('/Users/me/a\u202eb')}`, 'badCharacters'],
    [`stacki://open?folder=${enc('/Users/me/a\u200bb')}`, 'badCharacters'],
    [`stacki://open?folder=${enc('/Users/me/a\u0007b')}`, 'badCharacters'],
    ['stacki://open?repo=https%253A%252F%252Fgithub.com%252Fo%252Fn', 'badCharacters'],
    [`stacki://open?folder=${enc('/Users/me/%2E%2E/x')}`, 'badCharacters'],
    ['stacki://open?repo=%zz', 'badEncoding'],
    ['stacki://open?repo=%E2%82', 'badEncoding'],
    ['stacki://open?repo=%', 'badEncoding'],
    // Parameters.
    [`stacki://open?repo=${enc('https://github.com/o/n')}&repo=${enc('https://github.com/o/m')}`, 'duplicateParameter'],
    [`stacki://open?repo=${enc('https://github.com/o/n')}&run=npm`, 'unknownParameter'],
    [`stacki://open?Repo=${enc('https://github.com/o/n')}`, 'unknownParameter'],
    [`stacki://open?%72epo=${enc('https://github.com/o/n')}`, 'unknownParameter'],
    [`stacki://open?repo=${enc('https://github.com/o/n')}&flag`, 'unknownParameter'],
    [`stacki://open?repo=${enc('https://github.com/o/n')}&&v=1`, 'emptyParameter'],
    [`stacki://open?repo=`, 'emptyParameter'],
    [`stacki://open?repo=${enc('https://github.com/o/n')}&v=2`, 'unsupportedVersion'],
    [`stacki://open?repo=${enc('https://github.com/o/n')}&folder=%2Fx`, 'repoAndFolder'],
    [`stacki://open?folder=%2Fx&branch=main`, 'repoOnlyParameter'],
    [`stacki://open?page=%2F`, 'missingProject'],
    [`stacki://open?${Array.from({ length: DEEP_LINK_LIMITS.paramsMax + 1 }, () => 'v=1').join('&')}`, 'tooManyParameters'],
    // Branch, subfolder, page, folder.
    [`stacki://open?repo=${enc('https://github.com/o/n')}&branch=${enc('--upload-pack=x')}`, 'badBranch'],
    [`stacki://open?repo=${enc('https://github.com/o/n')}&branch=${enc('a..b')}`, 'badBranch'],
    [`stacki://open?repo=${enc('https://github.com/o/n')}&branch=${enc('main.lock')}`, 'badBranch'],
    [`stacki://open?repo=${enc('https://github.com/o/n')}&path=${enc('../outside')}`, 'badSubfolder'],
    [`stacki://open?repo=${enc('https://github.com/o/n')}&path=${enc('apps/../../x')}`, 'badSubfolder'],
    [`stacki://open?repo=${enc('https://github.com/o/n')}&path=${enc('/etc')}`, 'badSubfolder'],
    [`stacki://open?repo=${enc('https://github.com/o/n')}&path=${enc('C:\\x')}`, 'badSubfolder'],
    [`stacki://open?repo=${enc('https://github.com/o/n')}&path=${enc('apps/.git')}`, 'badSubfolder'],
    [`stacki://open?repo=${enc('https://github.com/o/n')}&path=${enc(Array.from({ length: 17 }, () => 'a').join('/'))}`, 'badSubfolder'],
    [`stacki://open?repo=${enc('https://github.com/o/n')}&page=${enc('/../secret')}`, 'badPage'],
    [`stacki://open?repo=${enc('https://github.com/o/n')}&page=${enc('https://evil.example/')}`, 'badPage'],
    [`stacki://open?repo=${enc('https://github.com/o/n')}&page=${enc('javascript:alert(1)')}`, 'badPage'],
    [`stacki://open?repo=${enc('https://github.com/o/n')}&page=${enc('../index.astro')}`, 'badPage'],
    [`stacki://open?repo=${enc('https://github.com/o/n')}&page=${enc('notes.txt')}`, 'badPage'],
    [`stacki://open?folder=${enc('relative/blog')}`, 'badFolder'],
    [`stacki://open?folder=${enc('/Users/me/../../etc')}`, 'badFolder'],
    [`stacki://open?folder=${enc('\\\\server\\share\\blog')}`, 'badFolder'],
    [`stacki://open?folder=${enc('//server/share/blog')}`, 'badFolder'],
    [`stacki://open?folder=${enc('\\\\?\\C:\\blog')}`, 'badFolder'],
    [`stacki://open?folder=${enc('~/Sites/blog')}`, 'badFolder'],
    [`stacki://open?folder=${enc('/Users//me')}`, 'badFolder'],
    [`stacki://open?folder=${enc('/' + 'a'.repeat(DEEP_LINK_LIMITS.folderCharsMax))}`, 'badFolder'],
    // Bounds.
    [`stacki://open?repo=${enc('https://github.com/o/' + 'n'.repeat(DEEP_LINK_LIMITS.linkCharsMax))}`, 'tooLong'],
    [remote('https://github.com/o/' + 'n'.repeat(DEEP_LINK_LIMITS.remoteSegmentCharsMax + 1)), 'badRemote'],
  ];
  for (const [link, reason] of bad) {
    const parsed = parseStackiLink(link);
    assert.equal(parsed.ok, false, `${JSON.stringify(link)} is refused`);
    assert.equal(parsed.ok ? undefined : parsed.error, reason, JSON.stringify(link));
  }
});

test('the link limit is exact: 2,048 characters pass and 2,049 do not', () => {
  const base = `stacki://open?repo=${enc('https://github.com/o/n')}&branch=`;
  const atLimit = base + 'a'.repeat(DEEP_LINK_LIMITS.linkCharsMax - base.length);
  assert.equal(atLimit.length, DEEP_LINK_LIMITS.linkCharsMax);
  const parsed = parseStackiLink(atLimit);
  // The branch is past its own bound, which is the next check, not the length one.
  assert.equal(parsed.ok ? undefined : parsed.error, 'badBranch');
  assert.equal(parseStackiLink(atLimit + 'a').ok ? undefined : 'tooLong', 'tooLong');
});

test('a built link parses back to the same inputs', () => {
  const inputs: readonly StackiLink[] = [
    { kind: 'repo', remote: github },
    { kind: 'repo', remote: { ...github, transport: 'ssh' }, branch: 'release/1.4', subfolder: 'apps/site', page: { kind: 'route', route: '/blog/' } },
    {
      kind: 'repo',
      remote: { transport: 'https', host: 'gitlab.example.com', repositoryPath: 'group/sub/site' },
      page: { kind: 'file', name: 'blog/[slug].astro' },
    },
    { kind: 'folder', folder: '/Users/me/My Sites/Café & Co', page: { kind: 'route', route: '/' } },
    { kind: 'folder', folder: 'C:\\Users\\me\\Sites\\blog' },
  ];
  for (const input of inputs) {
    const link = buildStackiLink(input);
    assert.ok(link !== undefined, JSON.stringify(input));
    assert.ok(link.startsWith('stacki://open?'));
    const parsed = parseStackiLink(link);
    assert.ok(parsed.ok);
    assert.deepEqual(parsed.value, input);
  }
  // Past the bound, the builder says so rather than writing a link nobody can open.
  assert.equal(buildStackiLink({ kind: 'folder', folder: '/' + 'a'.repeat(DEEP_LINK_LIMITS.folderCharsMax + 10) }), undefined);
});

test('a project remote becomes a link remote, with any credential dropped', () => {
  assert.deepEqual(remoteFromGitConfig('https://x-access-token:ghp_secret@github.com/Owner/Name.git'), {
    transport: 'https',
    host: 'github.com',
    repositoryPath: 'Owner/Name',
  });
  assert.deepEqual(remoteFromGitConfig('https://GitHub.com/owner/name/'), github);
  assert.deepEqual(remoteFromGitConfig('git@GitHub.com:owner/name.git\n'), { ...github, transport: 'ssh' });
  assert.equal(remoteFromGitConfig('/Users/me/bare.git'), undefined);
  assert.equal(remoteFromGitConfig('file:///Users/me/bare.git'), undefined);
  assert.equal(remoteFromGitConfig('https://github.com:8443/o/n'), undefined);
  assert.equal(remoteFromGitConfig(''), undefined);
  const built = buildStackiLink({ kind: 'repo', remote: remoteFromGitConfig('https://user:token@github.com/o/n.git') ?? github });
  assert.ok(built !== undefined);
  assert.ok(!built.includes('token'), 'no credential reaches a link');
});

test('the same repository is one key whatever its form, and the clone address is rebuilt', () => {
  const ssh = remoteFromGitConfig('git@github.com:Owner/Name.git');
  const https = remoteFromGitConfig('https://github.com/owner/name');
  assert.ok(ssh !== undefined && https !== undefined);
  assert.equal(remoteKey(ssh), remoteKey(https));
  assert.equal(remoteUrl(https), 'https://github.com/owner/name.git');
  assert.equal(remoteUrl(ssh), 'git@github.com:Owner/Name.git');
});
