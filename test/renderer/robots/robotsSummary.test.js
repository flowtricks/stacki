// Goal: the robots.txt panel's shortcuts say and do what they claim (owner request, 2026-12-03). The summary names
// how open the file is to each kind of crawler; each preset is one `access` change that, applied through the shared
// edit module, leaves the file saying what the preset's name says (every kind open, AI training closed, everything
// closed), whatever exceptions the file held before. Every help entry the panel's settings point at is an English
// string of one or two sentences, and every self-explanatory entry says why.
// Method: the pure model (src/features/robots/robotsSummary.ts) and the help registry (robotsHelp.ts), bundled as the
// app bundles them, over files written here; each preset applied with applyRobotsEdit and the result summarized again.
const test = require('node:test');
const assert = require('node:assert/strict');
const loadRenderer = require('../../helpers/rendererModule.js');

const summary = loadRenderer('src/features/robots/robotsSummary.ts');
const { ROBOTS_HELP } = loadRenderer('src/features/robots/robotsHelp.ts');
const { messages } = loadRenderer('shared/properties/i18n/messages/en/seo.ts');
const documents = loadRenderer('shared/properties/seo/robots/robotsDocument.ts');
const edits = loadRenderer('shared/properties/seo/robots/robotsEdits.ts');

const outline = (text) => documents.outlineRobots(documents.parseRobots(text));
const opennessOf = (text) => Object.fromEntries(summary.summarize(outline(text)).map((each) => [each.kind, each.openness]));

function applyPreset(text, preset) {
  const action = summary.presetAction(preset, outline(text));
  const result = edits.applyRobotsEdit(documents.parseRobots(text), { op: 'access', agents: action.agents, access: action.access });
  assert.ok(result.ok, preset);
  return documents.printRobots(result.value);
}

const MESSY = 'User-agent: *\nDisallow: /admin/\n\nUser-agent: GPTBot\nDisallow: /\n\nUser-agent: Googlebot\nAllow: /\n\nUser-agent: SomeBot\nDisallow: /\n';

test('the summary reads each kind of crawler from the file', () => {
  assert.deepEqual(opennessOf(''), { search: 'open', 'ai-training': 'open', 'ai-search': 'open' });
  assert.deepEqual(opennessOf('User-agent: *\nDisallow: /\n'), { search: 'closed', 'ai-training': 'closed', 'ai-search': 'closed' });
  assert.deepEqual(opennessOf('User-agent: *\nDisallow: /admin/\n'), { search: 'partly', 'ai-training': 'partly', 'ai-search': 'partly' });
  // One exception in a kind makes it partly open: the kind's crawlers disagree.
  assert.equal(opennessOf(MESSY)['ai-training'], 'partly');
});

test('Open to everyone opens every kind, whatever exceptions the file held', () => {
  assert.deepEqual(opennessOf(applyPreset(MESSY, 'open')), { search: 'open', 'ai-training': 'open', 'ai-search': 'open' });
  const agents = summary.presetAction('open', outline(MESSY)).agents;
  assert.equal(agents[0], '*');
  assert.deepEqual([...agents].sort(), ['*', 'GPTBot', 'Googlebot', 'SomeBot'].sort());
});

test("Private closes every kind, the file's own crawlers too", () => {
  const closed = applyPreset(MESSY, 'private');
  assert.deepEqual(opennessOf(closed), { search: 'closed', 'ai-training': 'closed', 'ai-search': 'closed' });
  assert.equal(edits.applyRobotsEdit(documents.parseRobots(closed), { op: 'access', agents: ['SomeBot'], access: 'block' }).ok, true);
});

test('Block AI training closes AI training only', () => {
  const after = opennessOf(applyPreset('', 'block-training'));
  assert.deepEqual(after, { search: 'open', 'ai-training': 'closed', 'ai-search': 'open' });
});

test('a preset names every crawler the file lists, however many', () => {
  const many = Array.from({ length: 120 }, (_, index) => `User-agent: Bot${index}\nDisallow: /\n`).join('\n');
  const agents = summary.presetAction('private', outline(many)).agents;
  for (let index = 0; index < 120; index += 1) {
    assert.ok(agents.includes(`Bot${index}`), `Bot${index}`);
  }
  assert.equal(agents[0], '*');
});

test('every help entry is a short English explanation, and every self-explanatory one says why', () => {
  const entries = Object.entries(ROBOTS_HELP);
  assert.ok(entries.length >= 10);
  for (const [id, entry] of entries) {
    if (entry.kind === 'help') {
      const text = messages[entry.key];
      assert.equal(typeof text, 'string', `${id}: ${entry.key} is an English string`);
      const sentences = text.split(/(?<=[.!?])\s+/).filter((each) => each.length > 0);
      assert.ok(sentences.length >= 1 && sentences.length <= 2, `${id}: one or two sentences, got ${sentences.length}`);
    } else {
      assert.equal(entry.kind, 'self', id);
      assert.ok(entry.reason.length > 20, `${id}: says why it needs no help`);
    }
  }
});
