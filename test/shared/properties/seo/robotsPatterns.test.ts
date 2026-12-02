// Goal: path rules in plain words write exactly the robots.txt line they say, keep the grammar Google and Bing
// honour (only `*` and a closing `$`, a leading `/`, bounded length), count the pages they match, and start a new
// rule at the useful action, never silently at Disallow (the owner's bug, 2026-12-02: picking /services/ under
// `Allow: /` wrote `Disallow: /services/` with no say). Many rules at once are one change.
// Method: each pattern built from typed words and read back, the refusals pinned, matches counted over a page
// list, and the `add-rules` change parsed with good and hostile input and applied to awkward files, each compared
// against the exact text expected.
import assert from 'node:assert/strict';
import test from 'node:test';
import { outlineRobots, parseRobots, printRobots } from '#dist/shared/properties/seo/robots/robotsDocument.js';
import { applyRobotsEdit, parseRobotsEdit } from '#dist/shared/properties/seo/robots/robotsEdits.js';
import {
  defaultRuleKind,
  groupBase,
  pagesMatching,
  patternPath,
  RULE_PATTERNS,
  shapeOf,
  validPattern,
} from '#dist/shared/properties/seo/robots/robotsPatterns.js';
import { SEO_LIMITS } from '#dist/shared/properties/seo/seoLimits.js';

const PAGES = ['/', '/about', '/services/', '/services/web', '/services/seo', '/blog/a', '/files/guide.pdf', '/preview-x', '/thank-you'];

function edit(source: string, change: unknown): string {
  const result = applyRobotsEdit(parseRobots(source), parseRobotsEdit(change));
  assert.ok(result.ok, 'the change applies');
  return printRobots(result.value);
}

test('each pattern writes the robots.txt path it says, and reads back in the same words', () => {
  const built = {
    folder: ['services', '/services/'],
    starts: ['/drafts', '/drafts'],
    ends: ['.pdf', '/*.pdf$'],
    contains: ['preview', '/*preview'],
    exact: ['/thank-you', '/thank-you$'],
  } as const;
  assert.deepEqual(Object.keys(built), [...RULE_PATTERNS]);
  for (const pattern of RULE_PATTERNS) {
    const [typed, path] = built[pattern];
    const result = patternPath(pattern, typed);
    assert.ok(result.ok, pattern);
    assert.equal(result.value, path, pattern);
    assert.ok(validPattern(result.value), `${pattern} keeps the grammar`);
    const shape = shapeOf(result.value);
    assert.equal(shape.kind === 'pattern' ? shape.pattern : shape.kind, pattern, `${path} reads back as ${pattern}`);
  }
  // Typed words are tidied, never trusted: slashes added or trimmed.
  assert.deepEqual(patternPath('folder', '/blog//'), { ok: true, value: '/blog/' });
  assert.deepEqual(patternPath('starts', 'drafts'), { ok: true, value: '/drafts' });
  assert.deepEqual(patternPath('exact', '  /a  '), { ok: true, value: '/a$' });
  assert.deepEqual(shapeOf('/'), { kind: 'site' });
  assert.deepEqual(shapeOf('/*'), { kind: 'site' });
  assert.deepEqual(shapeOf('/a/*/b'), { kind: 'custom' });
  assert.deepEqual(shapeOf('*.pdf'), { kind: 'custom' });
});

test('what a pattern cannot write is refused, with the reason', () => {
  assert.deepEqual(patternPath('starts', ''), { ok: false, error: 'empty' });
  assert.deepEqual(patternPath('folder', '///'), { ok: false, error: 'empty' });
  assert.deepEqual(patternPath('ends', '*.pdf'), { ok: false, error: 'marks' });
  assert.deepEqual(patternPath('contains', 'a$'), { ok: false, error: 'marks' });
  assert.deepEqual(patternPath('starts', '/a b'), { ok: false, error: 'space' });
  assert.deepEqual(patternPath('starts', '/a#b'), { ok: false, error: 'space' });
  assert.deepEqual(patternPath('starts', `/${'a'.repeat(SEO_LIMITS.pathCharsMax)}`), { ok: false, error: 'long' });
  assert.equal(patternPath('starts', `/${'a'.repeat(SEO_LIMITS.pathCharsMax - 1)}`).ok, true, 'the bound itself is allowed');
  for (const bad of ['a', '/a$b', '/a b', `/${'a'.repeat(SEO_LIMITS.pathCharsMax)}`, '*']) {
    assert.equal(validPattern(bad), false, bad);
  }
  for (const good of ['/', '/a$', '/*.pdf$', '/a/*/b']) {
    assert.equal(validPattern(good), true, good);
  }
});

test('a rule counts the pages it matches, longest-match grammar and all, and names a bounded few', () => {
  assert.deepEqual(pagesMatching('/services/', PAGES, 12), { count: 3, shown: ['/services/', '/services/web', '/services/seo'] });
  assert.deepEqual(pagesMatching('/*.pdf$', PAGES, 12), { count: 1, shown: ['/files/guide.pdf'] });
  assert.deepEqual(pagesMatching('/*preview', PAGES, 12), { count: 1, shown: ['/preview-x'] });
  assert.deepEqual(pagesMatching('/thank-you$', PAGES, 12), { count: 1, shown: ['/thank-you'] });
  assert.deepEqual(pagesMatching('/services/', PAGES, 1), { count: 3, shown: ['/services/'] });
  assert.deepEqual(pagesMatching('/nothing', PAGES, 12), { count: 0, shown: [] });
  assert.deepEqual(pagesMatching('', PAGES, 12), { count: 0, shown: [] }, 'an empty rule states nothing');
  assert.throws(() => pagesMatching('/', PAGES, 1.5), /whole number/);
});

test('a new rule starts at the useful action: Block under Allow /, Allow under Disallow /', () => {
  const allowAll = outlineRobots(parseRobots('User-agent: *\nAllow: /\n')).groups[0]?.rules ?? [];
  const blockAll = outlineRobots(parseRobots('User-agent: GPTBot\nDisallow: /\n')).groups[0]?.rules ?? [];
  assert.equal(groupBase(allowAll), 'allow');
  assert.equal(groupBase(blockAll), 'disallow');
  assert.equal(groupBase([]), 'allow', 'no rule lets everything in');
  assert.equal(
    groupBase([
      { kind: 'disallow', path: '/' },
      { kind: 'allow', path: '/' },
    ]),
    'allow',
    'Allow wins a tie',
  );
  assert.equal(defaultRuleKind('allow'), 'disallow');
  assert.equal(defaultRuleKind('disallow'), 'allow');
  // The owner's case, both ways: the line written is the action chosen, nothing else.
  assert.equal(
    edit('User-agent: *\nAllow: /\n', { op: 'add-rules', group: 0, kind: 'allow', paths: ['/services/'] }),
    'User-agent: *\nAllow: /\nAllow: /services/\n',
  );
  assert.equal(
    edit('User-agent: *\nAllow: /\n', { op: 'add-rules', group: 0, kind: defaultRuleKind(groupBase(allowAll)), paths: ['/services/'] }),
    'User-agent: *\nAllow: /\nDisallow: /services/\n',
  );
  assert.equal(
    edit('User-agent: GPTBot\nDisallow: /\n', { op: 'add-rules', group: 0, kind: defaultRuleKind(groupBase(blockAll)), paths: ['/blog/'] }),
    'User-agent: GPTBot\nDisallow: /\nAllow: /blog/\n',
  );
});

test('many rules are one change, in order, each once, keeping the file spelling and endings', () => {
  assert.equal(
    edit('# hi\r\nuser-agent: *\r\ndisallow: /a\r\n\r\n# end\r\n', { op: 'add-rules', group: 0, kind: 'disallow', paths: ['/b', '/c/', '/b', '/a'] }),
    '# hi\r\nuser-agent: *\r\ndisallow: /a\r\ndisallow: /b\r\ndisallow: /c/\r\n\r\n# end\r\n',
  );
  // A rule the group has with the other kind is still added: it is a different line.
  assert.equal(edit('User-agent: *\nDisallow: /a\n', { op: 'add-rules', group: 0, kind: 'allow', paths: ['/a'] }), 'User-agent: *\nDisallow: /a\nAllow: /a\n');
  // Nothing new: the file is as it was.
  assert.equal(edit('User-agent: *\nDisallow: /a\n', { op: 'add-rules', group: 0, kind: 'disallow', paths: ['/a'] }), 'User-agent: *\nDisallow: /a\n');
  // The index after the last group starts a general one.
  assert.equal(edit('', { op: 'add-rules', group: 0, kind: 'disallow', paths: ['/x', '/y'] }), 'User-agent: *\nDisallow: /x\nDisallow: /y\n');
  const stale = applyRobotsEdit(parseRobots('User-agent: *\n'), parseRobotsEdit({ op: 'add-rules', group: 3, kind: 'allow', paths: ['/x'] }));
  assert.deepEqual(stale, { ok: false, error: 'stale' });
  // One rule added through `add-rules` is the line `add-rule` writes: the same bytes either way.
  for (const source of ['User-agent: *\nAllow: /\n', 'user-agent: *\r\ndisallow: /a\r\n', '']) {
    assert.equal(
      edit(source, { op: 'add-rules', group: 0, kind: 'disallow', paths: ['/z/'] }),
      edit(source, { op: 'add-rule', group: 0, kind: 'disallow', path: '/z/' }),
    );
  }
});

test('the add-rules change is parsed at the boundary: bounded, typed, never trusted', () => {
  const good = { op: 'add-rules', group: 0, kind: 'disallow', paths: ['/a', '/*.pdf$'] };
  assert.deepEqual(parseRobotsEdit(good), good);
  const many = Array.from({ length: SEO_LIMITS.rulesPerEditMax }, (_, index) => `/p${index}`);
  assert.equal(parseRobotsEdit({ ...good, paths: many }).op, 'add-rules');
  for (const bad of [
    { ...good, paths: [] },
    { ...good, paths: [...many, '/one-more'] },
    { ...good, paths: ['/a b'] },
    { ...good, paths: ['/a\nUser-agent: *'] },
    { ...good, paths: ['no-slash'] },
    { ...good, paths: '/a' },
    { ...good, kind: 'block' },
    { ...good, group: -1 },
    { ...good, group: 1.5 },
  ]) {
    assert.throws(() => parseRobotsEdit(bad), Error, JSON.stringify(bad).slice(0, 80));
  }
});
