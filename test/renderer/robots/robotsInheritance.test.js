// Goal: "Who can visit" reads as inheritance (owner request, 2026-12-02) without changing a byte of robots.txt.
// Everyone is the root; a group's rule is the answer most of its crawlers give when all of them give their own;
// a crawler follows its group's rule when the group has one, else Everyone's. Only rows that differ are their own
// (and get a reset). Every action a row sends is the same `access` edit the editor always sent, so for the same
// settings the file is byte for byte what the old one-menu-per-row screen wrote. The Sitemap section's offer is
// worked out from the detected sitemap and the listed lines: add, already listed, another address, no site, none.
// Method: the pure model (src/features/robots/robotsInheritance.ts) and RobotsSitemaps' sitemapOffer, bundled as
// the app bundles them, over files written here; each configuration built twice (the old ops and the new row
// actions) through the shared edit module, and the printed files compared, with a few pinned in full.
const test = require('node:test');
const assert = require('node:assert/strict');
const loadRenderer = require('../../helpers/rendererModule.js');

const model = loadRenderer('src/features/robots/robotsInheritance.ts');
const documents = loadRenderer('shared/properties/seo/robots/robotsDocument.ts');
const edits = loadRenderer('shared/properties/seo/robots/robotsEdits.ts');
const crawlers = loadRenderer('shared/properties/seo/robots/robotsCrawlers.ts');
const { sitemapOffer } = loadRenderer('src/features/robots/RobotsSitemaps.tsx');

const SEARCH = crawlers.crawlersOf('search').map((crawler) => crawler.agent);
const TRAINING = crawlers.crawlersOf('ai-training').map((crawler) => crawler.agent);

const outline = (text) => documents.outlineRobots(documents.parseRobots(text));

function apply(text, actions) {
  let document = documents.parseRobots(text);
  for (const action of actions) {
    const result = edits.applyRobotsEdit(document, { op: 'access', agents: action.agents, access: action.access });
    assert.ok(result.ok, JSON.stringify(action));
    document = result.value;
  }
  return documents.printRobots(document);
}

test('a file with no own groups: every row inherits from Everyone, nothing stands out', () => {
  const file = outline('User-agent: *\nDisallow: /admin/\n');
  assert.equal(model.everyoneRule(file), 'partly');
  const rules = model.groupRules(file, SEARCH);
  assert.deepEqual(rules.rule, { kind: 'inherit', from: 'everyone', effective: 'partly' });
  for (const crawler of rules.crawlers) {
    assert.deepEqual(crawler.rule, { kind: 'inherit', from: 'everyone', effective: 'partly' });
    assert.equal(model.isOverride(crawler.rule), false);
  }
  assert.deepEqual(model.exceptionsOf(rules), []);
  assert.equal(model.everyoneRule(outline('')), 'allow', 'no `*` group lets everyone in');
  assert.equal(model.everyoneRule(outline('User-agent: *\nDisallow: /\n')), 'block');
});

test('a group rule: its crawlers inherit from the group; one that differs is its own exception', () => {
  const blocked = apply('User-agent: *\nAllow: /\n', [model.chooseGroup(TRAINING, 'block')]);
  const all = model.groupRules(outline(blocked), TRAINING);
  assert.deepEqual(all.rule, { kind: 'own', choice: 'block' });
  assert.ok(all.crawlers.every((crawler) => crawler.rule.kind === 'inherit' && crawler.rule.from === 'group' && crawler.rule.effective === 'block'));
  // One crawler allowed again: the group keeps its rule (most still block), the crawler stands out.
  const one = apply(blocked, [model.chooseCrawler('CCBot', 'allow')]);
  const rules = model.groupRules(outline(one), TRAINING);
  assert.deepEqual(rules.rule, { kind: 'own', choice: 'block' });
  assert.deepEqual(model.exceptionsOf(rules), ['CCBot']);
  assert.deepEqual(rules.crawlers.find((crawler) => crawler.agent === 'CCBot')?.rule, { kind: 'own', choice: 'allow' });
  // Its reset returns it to the group's rule (written as its own line, the only way robots.txt says it).
  const reset = model.resetCrawler('CCBot', rules.rule);
  assert.deepEqual(reset, { agents: ['CCBot'], access: 'block' });
  assert.equal(model.groupRules(outline(apply(one, [reset])), TRAINING).rule.kind, 'own');
  assert.deepEqual(model.exceptionsOf(model.groupRules(outline(apply(one, [reset])), TRAINING)), []);
  // The group's reset sends every crawler back to Everyone, and the file back to what it was.
  assert.equal(apply(one, [model.resetGroup(TRAINING)]), 'User-agent: *\nAllow: /\n');
});

test('no group rule when some crawlers follow Everyone or the answers tie: the group is mixed', () => {
  const some = outline('User-agent: *\nAllow: /\n\nUser-agent: Googlebot\nDisallow: /\n');
  const rules = model.groupRules(some, SEARCH);
  assert.deepEqual(rules.rule, { kind: 'mixed' });
  assert.deepEqual(model.exceptionsOf(rules), ['Googlebot']);
  assert.deepEqual(rules.crawlers.find((crawler) => crawler.agent === 'Bingbot')?.rule, { kind: 'inherit', from: 'everyone', effective: 'allow' });
  // Reset with no group rule: the crawler follows Everyone again.
  assert.deepEqual(model.resetCrawler('Googlebot', rules.rule), { agents: ['Googlebot'], access: 'default' });
  assert.deepEqual(model.resetCrawler('Googlebot', undefined), { agents: ['Googlebot'], access: 'default' });
  // Two allow, two block: a tie is no rule.
  const tie = apply('', [
    model.chooseCrawler('Googlebot', 'allow'),
    model.chooseCrawler('Bingbot', 'allow'),
    model.chooseCrawler('DuckDuckBot', 'block'),
    model.chooseCrawler('Applebot', 'block'),
  ]);
  assert.deepEqual(model.groupRules(outline(tie), SEARCH).rule, { kind: 'mixed' });
  assert.equal(model.exceptionsOf(model.groupRules(outline(tie), SEARCH)).length, 4);
  // Path rules of its own are a crawler's own answer, never a group rule.
  const partly = outline('User-agent: Googlebot\nUser-agent: Bingbot\nUser-agent: DuckDuckBot\nUser-agent: Applebot\nDisallow: /a/\n');
  assert.deepEqual(model.groupRules(partly, SEARCH).rule, { kind: 'mixed' });
  assert.ok(model.groupRules(partly, SEARCH).crawlers.every((crawler) => crawler.rule.kind === 'own' && crawler.rule.choice === 'partly'));
  assert.deepEqual(model.loneRule(partly, 'Googlebot'), { kind: 'own', choice: 'partly' });
  assert.deepEqual(model.loneRule(partly, 'SomeBot'), { kind: 'inherit', from: 'everyone', effective: 'allow' });
});

test('every action is a named crawler set, never empty', () => {
  assert.throws(() => model.groupRules(outline(''), []), /a group names some crawlers/);
  assert.throws(() => model.chooseGroup([], 'block'), /a group names some crawlers/);
  assert.throws(() => model.resetGroup([]), /a group names some crawlers/);
  assert.throws(() => model.chooseCrawler('', 'block'), /a crawler is named/);
  assert.throws(() => model.resetCrawler('', undefined), /a crawler is named/);
  assert.throws(() => model.resetCrawler('X', { kind: 'own', choice: 'partly' }), /Allowed or Blocked/);
});

// The same settings reached the old way (one menu per row, "Same as everyone" for default) and the new way (group
// rules, crawler overrides, resets) print the same file.
const CONFIGURATIONS = [
  {
    start: 'User-agent: *\nAllow: /\n',
    old: [{ agents: ['*'], access: 'block' }],
    next: () => [{ agents: ['*'], access: 'block' }],
  },
  {
    start: 'User-agent: *\nAllow: /\n',
    old: [{ agents: TRAINING, access: 'block' }],
    next: () => [model.chooseGroup(TRAINING, 'block')],
  },
  {
    start: 'User-agent: *\nDisallow: /admin/\n',
    old: [
      { agents: TRAINING, access: 'block' },
      { agents: ['CCBot'], access: 'allow' },
    ],
    next: () => [model.chooseGroup(TRAINING, 'block'), model.chooseCrawler('CCBot', 'allow')],
  },
  {
    start: 'User-agent: *\nAllow: /\n\nUser-agent: GPTBot\nDisallow: /\n',
    old: [{ agents: ['GPTBot'], access: 'default' }],
    next: (file) => [model.resetCrawler('GPTBot', model.groupRules(outline(file), TRAINING).rule)],
  },
  {
    start: '# rules\r\nuser-agent: *\r\ndisallow: /private/\r\n',
    old: [
      { agents: SEARCH, access: 'allow' },
      { agents: SEARCH, access: 'default' },
      { agents: ['Bingbot'], access: 'block' },
    ],
    next: () => [model.chooseGroup(SEARCH, 'allow'), model.resetGroup(SEARCH), model.chooseCrawler('Bingbot', 'block')],
  },
  {
    start: 'User-agent: *\nAllow: /\n',
    old: [
      { agents: TRAINING, access: 'block' },
      { agents: ['CCBot'], access: 'allow' },
      { agents: ['CCBot'], access: 'block' },
    ],
    // The new reset of an exception under a group rule writes the group's answer: the old menu's "Blocked".
    next: (file) => {
      const first = apply(file, [model.chooseGroup(TRAINING, 'block'), model.chooseCrawler('CCBot', 'allow')]);
      return [
        model.chooseGroup(TRAINING, 'block'),
        model.chooseCrawler('CCBot', 'allow'),
        model.resetCrawler('CCBot', model.groupRules(outline(first), TRAINING).rule),
      ];
    },
  },
];

test('for the same settings, the new rows write exactly the file the old menus wrote', () => {
  for (const [index, configuration] of CONFIGURATIONS.entries()) {
    const before = apply(configuration.start, configuration.old);
    const after = apply(configuration.start, configuration.next(configuration.start));
    assert.equal(after, before, `configuration ${index}`);
  }
  // A few pinned in full, so a change to how lines are written shows here too.
  assert.equal(
    apply('User-agent: *\nAllow: /\n', CONFIGURATIONS[1].next()),
    `User-agent: *\nAllow: /\n\n${TRAINING.map((agent) => `User-agent: ${agent}`).join('\n')}\nDisallow: /\n`,
  );
  assert.equal(
    apply(
      'User-agent: *\nAllow: /\n\nUser-agent: GPTBot\nDisallow: /\n',
      CONFIGURATIONS[3].next('User-agent: *\nAllow: /\n\nUser-agent: GPTBot\nDisallow: /\n'),
    ),
    'User-agent: *\nAllow: /\n',
  );
});

test("the Sitemap section offers the site's own sitemap once, and says why when it cannot", () => {
  const found = { kind: 'found', origin: 'integration', files: ['sitemap-index.xml'], addresses: ['https://x.test/sitemap-index.xml'] };
  assert.deepEqual(sitemapOffer(found, []), { kind: 'add', url: 'https://x.test/sitemap-index.xml' });
  assert.deepEqual(sitemapOffer(found, ['https://x.test/sitemap-index.xml']), { kind: 'listed', url: 'https://x.test/sitemap-index.xml' });
  assert.deepEqual(sitemapOffer(found, ['https://old.test/sitemap.xml']), { kind: 'mismatch', url: 'https://x.test/sitemap-index.xml' });
  assert.deepEqual(sitemapOffer(found, ['https://old.test/sitemap.xml', 'https://x.test/sitemap-index.xml']), {
    kind: 'listed',
    url: 'https://x.test/sitemap-index.xml',
  });
  assert.deepEqual(sitemapOffer({ ...found, addresses: [] }, []), { kind: 'no-site' });
  assert.deepEqual(sitemapOffer({ kind: 'none' }, []), { kind: 'none' });
  assert.deepEqual(sitemapOffer({ kind: 'none' }, ['https://x.test/s.xml']), { kind: 'none' });
});
