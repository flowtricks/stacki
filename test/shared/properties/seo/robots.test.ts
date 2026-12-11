// Goal: the robots.txt editor never loses or changes a byte it does not own, reads groups and matching the
// way crawlers do, and refuses every value that could write more than the gesture. Method: round-trips over
// awkward files (CRLF, byte order mark, comments, unknown directives, no final newline), each edit compared
// against the exact text expected, and every boundary parser given good and hostile input.
import assert from 'node:assert/strict';
import test from 'node:test';
import { outlineRobots, parseRobots, printRobots } from '#dist/shared/properties/seo/robots/robotsDocument.js';
import { applyRobotsEdit, parseRobotsEdit, starterRobots } from '#dist/shared/properties/seo/robots/robotsEdits.js';
import { accessOf, newlyBlockedSearchEngines, pathMatches } from '#dist/shared/properties/seo/robots/robotsAccess.js';

const AWKWARD = [
  '﻿# Our rules\r\n\r\nuser-agent:*   # everyone\r\nDisallow : /admin/\r\nCrawl-delay: 10\r\nContent-Signal: search=yes, ai-train=no\r\n\r\nSITEMAP: https://example.com/sitemap.xml',
  '',
  '\n\n# only a comment\n',
  'User-agent: a\rDisallow: /\r',
  'not a directive at all\nUser-agent: *\nNoindex: /x\n',
];

function edit(source: string, change: unknown): string {
  const result = applyRobotsEdit(parseRobots(source), parseRobotsEdit(change));
  assert.ok(result.ok, 'the change applies');
  return printRobots(result.value);
}

test('a file read and written back is the same text', () => {
  for (const source of AWKWARD) {
    assert.equal(printRobots(parseRobots(source)), source);
  }
});

test('groups, sitemaps and unknown directives are told apart', () => {
  const outline = outlineRobots(parseRobots(AWKWARD[0] ?? ''));
  assert.equal(outline.groups.length, 1);
  assert.deepEqual(
    outline.groups[0]?.agents.map((agent) => agent.name),
    ['*'],
  );
  assert.deepEqual(
    outline.groups[0]?.rules.map((rule) => [rule.kind, rule.path]),
    [['disallow', '/admin/']],
  );
  assert.deepEqual(
    outline.groups[0]?.others.map((other) => other.field),
    ['crawl-delay', 'content-signal'],
  );
  assert.equal(outline.sitemaps[0]?.url, 'https://example.com/sitemap.xml');
  assert.deepEqual(outlineRobots(parseRobots(AWKWARD[4] ?? '')).unreadable, [0]);
});

test('a new rule uses the file spelling and line ending and touches nothing else', () => {
  assert.equal(
    edit('# hi\r\nuser-agent: *\r\ndisallow: /a\r\n\r\n# end\r\n', { op: 'add-rule', group: 0, kind: 'disallow', path: '/b' }),
    '# hi\r\nuser-agent: *\r\ndisallow: /a\r\ndisallow: /b\r\n\r\n# end\r\n',
  );
});

test('a rewritten rule keeps its spacing and comment', () => {
  assert.equal(
    edit('User-agent: *\n  Disallow:   /old   # why\n', { op: 'set-rule', line: 1, kind: 'disallow', path: '/new' }),
    'User-agent: *\n  Disallow:   /new   # why\n',
  );
  assert.equal(edit('User-agent: *\nDisallow:\n', { op: 'set-rule', line: 1, kind: 'disallow', path: '/x' }), 'User-agent: *\nDisallow: /x\n');
});

test('blocking one crawler adds its own group after the others, before the sitemap', () => {
  assert.equal(
    edit('User-agent: *\nAllow: /\n\nSitemap: https://x.test/s.xml\n', { op: 'access', agents: ['GPTBot', 'CCBot'], access: 'block' }),
    'User-agent: *\nAllow: /\n\nUser-agent: GPTBot\nUser-agent: CCBot\nDisallow: /\n\nSitemap: https://x.test/s.xml\n',
  );
});

test('a crawler leaving a shared group takes nothing else with it', () => {
  const shared = 'User-agent: GPTBot\nUser-agent: CCBot\nDisallow: /\n';
  assert.equal(edit(shared, { op: 'access', agents: ['GPTBot'], access: 'default' }), 'User-agent: CCBot\nDisallow: /\n');
  assert.equal(edit(shared, { op: 'access', agents: ['CCBot', 'GPTBot'], access: 'default' }), '');
  assert.equal(edit(shared, { op: 'access', agents: ['GPTBot'], access: 'allow' }), 'User-agent: CCBot\nDisallow: /\n\nUser-agent: GPTBot\nAllow: /\n');
});

test('a group of its own is rewritten where it stands and keeps its other directives', () => {
  assert.equal(
    edit('# bots\nUser-agent: *\nDisallow: /a\nCrawl-delay: 5\nAllow: /a/b\n', { op: 'access', agents: ['*'], access: 'block' }),
    '# bots\nUser-agent: *\nDisallow: /\nCrawl-delay: 5\n',
  );
});

test('sitemap lines are added once and removed alone', () => {
  const once = edit('User-agent: *\nAllow: /', { op: 'add-sitemap', url: 'https://x.test/sitemap-index.xml' });
  assert.equal(once, 'User-agent: *\nAllow: /\n\nSitemap: https://x.test/sitemap-index.xml\n');
  assert.equal(edit(once, { op: 'add-sitemap', url: 'https://x.test/sitemap-index.xml' }), once);
  assert.equal(edit(once, { op: 'remove-sitemap', line: 3 }), 'User-agent: *\nAllow: /\n');
});

test('a change naming a line that is not what it says is stale', () => {
  const document = parseRobots('# c\nUser-agent: *\n');
  assert.equal(applyRobotsEdit(document, parseRobotsEdit({ op: 'remove-rule', line: 0 })).ok, false);
  assert.equal(applyRobotsEdit(document, parseRobotsEdit({ op: 'remove-group', group: 3 })).ok, false);
});

test('values that could write more than the gesture are refused', () => {
  const hostile = [
    { op: 'add-rule', group: 0, kind: 'disallow', path: '/a\nSitemap: https://evil.test' },
    { op: 'add-rule', group: 0, kind: 'disallow', path: '/a x' },
    { op: 'add-rule', group: 0, kind: 'disallow', path: 'admin' },
    { op: 'add-rule', group: 0, kind: 'disallow', path: '/a # b' },
    { op: 'add-rule', group: 0, kind: 'noindex', path: '/a' },
    { op: 'access', agents: ['Bot\r\nAllow: /'], access: 'block' },
    { op: 'access', agents: [], access: 'block' },
    { op: 'add-sitemap', url: 'javascript:alert(1)' },
    { op: 'add-sitemap', url: 'https://user:pass@x.test/s.xml' },
    { op: 'add-sitemap', url: `https://x.test/${'a'.repeat(2 * 1024 * 1024)}` },
    { op: 'write', text: 'anything' },
  ];
  for (const change of hostile) {
    assert.throws(() => parseRobotsEdit(change), Error, JSON.stringify(change).slice(0, 80));
  }
  const agents = Array.from({ length: 500 }, (_, index) => `b${index}`);
  assert.deepEqual(parseRobotsEdit({ op: 'access', agents, access: 'block' }), { op: 'access', agents, access: 'block' }, 'any number of crawlers');
});

test('matching follows the longest rule, with Allow winning a tie', () => {
  assert.ok(pathMatches('/a*b$', '/axxb'));
  assert.ok(!pathMatches('/a*b$', '/axxbc'));
  assert.ok(pathMatches('/*.pdf$', '/files/x.pdf'));
  assert.ok(!pathMatches(`/${'*a'.repeat(200)}$`, `/${'a'.repeat(100)}b`));
  const of = (source: string, agent: string) => accessOf(outlineRobots(parseRobots(source)), agent);
  assert.equal(of('User-agent: *\nDisallow: /\n', 'Googlebot'), 'blocked');
  assert.equal(of('User-agent: *\nDisallow: /\nAllow: /public/\n', 'Googlebot'), 'partly');
  assert.equal(of('User-agent: *\nDisallow: /\n\nUser-agent: Googlebot\nAllow: /\n', 'Googlebot'), 'open');
  assert.equal(of('User-agent: *\nDisallow:\n', 'Googlebot'), 'open');
  assert.equal(of('User-agent: *\nDisallow: /admin\n', 'Bingbot'), 'partly');
});

test('only a change that newly shuts search engines out is flagged', () => {
  const open = parseRobots('User-agent: *\nAllow: /\n');
  const shut = parseRobots('User-agent: *\nDisallow: /\n');
  assert.ok(newlyBlockedSearchEngines(open, shut).includes('Google'));
  assert.deepEqual(newlyBlockedSearchEngines(shut, shut), []);
  assert.deepEqual(newlyBlockedSearchEngines(open, parseRobots('User-agent: GPTBot\nDisallow: /\n')), []);
});

test('a new robots.txt allows everyone and names the sitemap', () => {
  assert.equal(starterRobots('https://x.test/sitemap-index.xml'), 'User-agent: *\nAllow: /\n\nSitemap: https://x.test/sitemap-index.xml\n');
  assert.equal(starterRobots(undefined), 'User-agent: *\nAllow: /\n');
});
