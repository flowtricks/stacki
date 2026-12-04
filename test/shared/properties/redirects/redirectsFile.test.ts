// Goal: the `_redirects` reader understands every form Cloudflare and Netlify document (comments, blank lines,
// splats, placeholders, status codes, Netlify's force mark, query matching, conditions, full-URL sources) and
// keeps every line it cannot read exactly as written; an edit adds, replaces or removes one line and leaves every
// other byte alone (CRLF, no final newline, indentation, spacing); only plain 301/302 rules are offered for
// editing. The hosting files shown beside it (vercel.json, netlify.toml, .htaccess) are read tolerantly. Every
// typed address is checked at the boundary. Method: exact text comparisons over awkward files, and good and
// hostile values for each parser.
import assert from 'node:assert/strict';
import test from 'node:test';
import { editedRedirects, isPlainRule, parseRedirectsFile, parseRuleLine, ruleText } from '#dist/shared/properties/redirects/redirectsFile.js';
import { htaccessRules, netlifyRules, vercelRules } from '#dist/shared/properties/redirects/hostRules.js';
import { newAddress, oldAddress, redirectStatus } from '#dist/shared/properties/redirects/redirectValues.js';
import { parseRedirectsChangeRequest } from '#dist/shared/properties/redirects/redirectsContract.js';
import { measureSpeedFactor } from '../../../helpers/scaleFixtures.ts';

const AWKWARD = [
  '# Moved pages',
  '/old-page   /new-page   301',
  '/blog/*  /articles/:splat  302',
  '/news/:year/:slug  /posts/:slug',
  '/store id=:id  /products/:id  301',
  '/fr/*  /fr/index.html  200  Country=fr',
  '/forced  /elsewhere  301!',
  'https://old.example.com/*  https://example.com/:splat  301!',
  '',
  'this line is not a rule',
  '  /indented  /kept  302',
].join('\r\n');

test('every documented form is read; what is not a rule is kept as written', () => {
  const file = parseRedirectsFile(AWKWARD);
  assert.equal(file.eol, '\r\n');
  assert.equal(file.closed, false);
  assert.deepEqual(
    file.lines.map((line) => line.kind),
    ['comment', 'rule', 'rule', 'rule', 'rule', 'rule', 'rule', 'rule', 'blank', 'unreadable', 'rule'],
  );
  const rules = file.lines.flatMap((line) => (line.kind === 'rule' ? [line.rule] : []));
  assert.deepEqual(rules[1], { from: '/blog/*', to: '/articles/:splat', status: 302, force: false, query: [], conditions: [] });
  assert.deepEqual(rules[2], { from: '/news/:year/:slug', to: '/posts/:slug', status: undefined, force: false, query: [], conditions: [] });
  assert.deepEqual(rules[3]?.query, ['id=:id']);
  assert.deepEqual(rules[4]?.conditions, ['Country=fr']);
  assert.equal(rules[5]?.force, true);
  assert.deepEqual(rules.map(isPlainRule), [true, true, true, false, false, false, false, true], 'only an old and new address with 301 or 302 is edited here');
});

test('an edit changes one line and keeps every other byte', () => {
  const replaced = editedRedirects(AWKWARD, {
    kind: 'replace',
    index: 1,
    line: ruleText({ from: '/old-page', to: '/newer', status: 302 }, '/old-page   /new-page   301'),
  });
  assert.equal(replaced, AWKWARD.replace('/old-page   /new-page   301', '/old-page   /newer   302'));
  const removed = editedRedirects(AWKWARD, { kind: 'remove', index: 3 });
  assert.equal(removed, AWKWARD.replace('/news/:year/:slug  /posts/:slug\r\n', ''));
  const added = editedRedirects(AWKWARD, { kind: 'add', line: ruleText({ from: '/a', to: '/b', status: 301 }, '  /indented  /kept  302') });
  assert.equal(added, `${AWKWARD}\r\n  /a  /b  301\r\n`);
  assert.equal(editedRedirects('', { kind: 'add', line: '/a  /b  301' }), '/a  /b  301\n');
  assert.equal(editedRedirects('/a /b 301\n', { kind: 'remove', index: 0 }), '');
});

test('a file read and edited back keeps its closing newline, or its lack of one', () => {
  assert.equal(editedRedirects('/a /b\n/c /d', { kind: 'replace', index: 0, line: '/a /e 301' }), '/a /e 301\n/c /d');
  assert.equal(editedRedirects('/a /b\n/c /d\n', { kind: 'replace', index: 1, line: '/c /e 301' }), '/a /b\n/c /e 301\n');
});

test('lines that only look like rules are not rules', () => {
  for (const line of ['/only-one-address', '/a /b notastatus', 'relative /b 301', '/a key /b', '#/a /b']) {
    assert.equal(parseRuleLine(line), undefined, line);
  }
});

test('a long file is read whole: no count cuts it short', () => {
  // Never cut to a count (AGENTS.md): 4,100 rules are all listed.
  const long = Array.from({ length: 4100 }, (_, index) => `/a${index} /b${index} 301`).join('\n');
  const file = parseRedirectsFile(long);
  assert.equal(file.lines.length, 4100);
  // Nor to a size: 3 MB of line breaks is every line.
  const blank = parseRedirectsFile('\n'.repeat(3_000_000));
  assert.equal(blank.lines.length, 3_000_000);
});

test('typed addresses are checked: one line, no spaces or quotes, the right start', () => {
  assert.equal(oldAddress(' /old '), '/old');
  assert.equal(newAddress('https://example.com/x'), 'https://example.com/x');
  assert.equal(newAddress('/blog/[slug]'), '/blog/[slug]');
  for (const bad of ['', 'old', '//evil.com', '/a b', "/a'b", '/a"b', '/a\nb', 'x'.repeat(3000), 42]) {
    assert.throws(() => oldAddress(bad), String(bad).slice(0, 20));
  }
  for (const bad of ['javascript:alert(1)', 'ftp://x', '//evil.com', 'new', '/a b', 'https://user@host/x']) {
    assert.throws(() => newAddress(bad), bad);
  }
  assert.equal(redirectStatus(302), 302);
  for (const bad of [200, 307, '301', undefined]) {
    assert.throws(() => redirectStatus(bad), String(bad));
  }
});

test('edit requests are parsed whole and refused for every bad shape', () => {
  const revision = 'a'.repeat(64);
  assert.deepEqual(parseRedirectsChangeRequest({ revision, edit: { kind: 'add', rule: { from: '/a', to: '/b', status: 301 } } }), {
    revision,
    edit: { kind: 'add', rule: { from: '/a', to: '/b', status: 301 } },
  });
  assert.deepEqual(parseRedirectsChangeRequest({ revision, edit: { kind: 'add-many', rules: [{ from: '/a', to: '/b', status: 302 }] } }).edit, {
    kind: 'add-many',
    rules: [{ from: '/a', to: '/b', status: 302 }],
  });
  assert.deepEqual(parseRedirectsChangeRequest({ revision, edit: { kind: 'move', id: 3 } }).edit, { kind: 'move', id: 3, before: undefined });
  assert.deepEqual(parseRedirectsChangeRequest({ revision, edit: { kind: 'move', id: 3, before: 0 } }).edit, { kind: 'move', id: 3, before: 0 });
  // A move keeps every line byte for byte, only in a new place.
  assert.equal(editedRedirects('# top\n/a /b\n/c  /d  302\n', { kind: 'move', index: 2, before: 1 }), '# top\n/c  /d  302\n/a /b\n');
  assert.equal(editedRedirects('/a /b\n/c /d\n/e /f\n', { kind: 'move', index: 0, before: undefined }), '/c /d\n/e /f\n/a /b\n');
  assert.equal(editedRedirects('/a /b\n/c /d\n/e /f\n', { kind: 'move', index: 0, before: 2 }), '/c /d\n/a /b\n/e /f\n');
  for (const bad of [
    undefined,
    {},
    { revision: 'short', edit: { kind: 'remove', id: 0 } },
    { revision, edit: { kind: 'rename', id: 0 } },
    { revision, edit: { kind: 'remove', id: -1 } },
    { revision, edit: { kind: 'remove', id: 1.5 } },
    { revision, edit: { kind: 'remove', id: 2 ** 53 } },
    { revision, edit: { kind: 'add-many', rules: [] } },
    { revision, edit: { kind: 'move', id: 0, before: -1 } },
    { revision, edit: { kind: 'update', id: 0, rule: { from: '/a', to: '/b', status: 418 } } },
    { revision, edit: { kind: 'add', rule: { from: 'a', to: '/b', status: 301 } } },
    { revision, edit: { kind: 'add', rule: { from: '/a', to: '/b c', status: 301 } } },
  ]) {
    assert.throws(() => parseRedirectsChangeRequest(bad), JSON.stringify(bad));
  }
});

test('other hosting files are read tolerantly and never trusted', () => {
  assert.deepEqual(
    vercelRules(
      '{ "redirects": [{ "source": "/a", "destination": "/b", "permanent": true }, { "source": "/c", "destination": "/d", "statusCode": 302 }, { "source": 3 }] }',
    ).rules,
    [
      { from: '/a', to: '/b', status: 308 },
      { from: '/c', to: '/d', status: 302 },
    ],
  );
  assert.equal(vercelRules('{ not json').unreadable, true);
  assert.deepEqual(vercelRules('{ "rewrites": [] }'), { rules: [], unreadable: false });
  const toml = [
    '[build]',
    'publish = "dist"',
    '',
    '[[redirects]]',
    '  from = "/old"',
    '  to = "/new"',
    '  status = 302 # temporary',
    '',
    '[[redirects]]',
    "  from = '/x'",
    "  to = '/y'",
    '  force = true',
    '[[headers]]',
    '  for = "/*"',
  ].join('\n');
  assert.deepEqual(netlifyRules(toml).rules, [
    { from: '/old', to: '/new', status: 302 },
    { from: '/x', to: '/y', status: 301 },
  ]);
  const htaccess = [
    '# Apache',
    'Redirect 301 /old /new',
    'Redirect /temp /elsewhere',
    'RedirectPermanent /a /b',
    'RedirectMatch 302 ^/blog/(.*)$ /posts/$1',
    'RewriteEngine On',
    'RewriteRule ^x$ /y [R=301,L]',
    'RewriteRule ^internal$ /z [L]',
  ].join('\n');
  assert.deepEqual(htaccessRules(htaccess).rules, [
    { from: '/old', to: '/new', status: 301 },
    { from: '/temp', to: '/elsewhere', status: 302 },
    { from: '/a', to: '/b', status: 301 },
    { from: '^/blog/(.*)$', to: '/posts/$1', status: 302 },
    { from: '^x$', to: '/y', status: 301 },
  ]);
});

test('a redirects file of any size is read whole, fast (AGENTS.md rule 11)', () => {
  // Past the old 512 KiB, 4,000 lines and 2,000 rules: 50,000 rules in each format.
  const count = 50_000;
  const lines = Array.from({ length: count }, (_, index) => `/old-${index}  /new-${index}  301`).join('\n');
  assert.ok(lines.length > 512 * 1024, 'the file is past the old size bound');
  const started = performance.now();
  const file = parseRedirectsFile(lines);
  assert.equal(file.lines.length, count);
  const vercel = vercelRules(JSON.stringify({ redirects: Array.from({ length: count }, (_, index) => ({ source: `/o${index}`, destination: `/n${index}` })) }));
  assert.equal(vercel.rules.length, count);
  const netlify = netlifyRules(Array.from({ length: count }, (_, index) => `[[redirects]]\nfrom = "/o${index}"\nto = "/n${index}"`).join('\n'));
  assert.equal(netlify.rules.length, count);
  const apache = htaccessRules(Array.from({ length: count }, (_, index) => `Redirect 301 /o${index} /n${index}`).join('\n'));
  assert.equal(apache.rules.length, count);
  const elapsedMs = performance.now() - started;
  // The bound on the reference machine, scaled by how much slower this one runs a fixed workload (scaleFixtures.ts).
  const readMsBound = Math.round(10_000 * measureSpeedFactor());
  assert.ok(elapsedMs < readMsBound, `read in ${elapsedMs.toFixed(0)} ms`);
});
