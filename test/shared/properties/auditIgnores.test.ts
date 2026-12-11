// Goal: `.stacki/audits.json` parses only into a bounded, unique list of
// ignored finding ids, each with an optional reason (files from when a reason
// was required read unchanged); every other shape is refused with a message
// naming the field; what is written reads back, a plain ignore without a
// `reason` key; adding and removing keep the list unique. The agent task value is bounded where it is built. The
// retired fields (`tokens`, `placeholders`, `customAudits`) read in any shape and either version, never cost a live
// field, and are dropped on the next save; entries for checks that moved to the lint audits are live and stay.
// Method: parse the known-good file, then each known-bad shape and each bound
// just past its limit, pinning the error; round-trip through the serializer;
// exercise withIgnore / withoutIgnore; build agent tasks across their bounds.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  EMPTY_AUDIT_IGNORES,
  parseAuditIgnores,
  parseAuditIgnoresSource,
  serializeAuditIgnores,
  withIgnore,
  withoutIgnore,
  withCheckSetting,
  withIgnoredPage,
  withoutAnyIgnores,
  withoutIgnoredPage,
  hasRetiredCustomAudits,
} from '#dist/shared/properties/auditIgnores.js';
import { ignoreReasons, ignoredEntryCount, ignoredGroups } from '#dist/shared/properties/auditIgnoreList.js';
import { AGENT_TASK_LIMITS, agentTask } from '#dist/shared/properties/agentTask.js';
import { validateMetadata } from '#dist/shared/properties/projectMetadata.js';

const good = { ...EMPTY_AUDIT_IGNORES, ignored: [{ id: 'img-alt|src/pages/index.astro|0.1|src="/a.png"', reason: 'Decorative hero' }] };

test('the good file parses', () => {
  assert.deepEqual(parseAuditIgnores(good), good);
  assert.deepEqual(parseAuditIgnoresSource(undefined), EMPTY_AUDIT_IGNORES);
  assert.doesNotThrow(() => validateMetadata('audits', JSON.stringify(good)));
});

test('each bad shape is refused, naming the field', () => {
  const bad: readonly (readonly [unknown, RegExp])[] = [
    [undefined, /expected an object/],
    [[], /expected an object/],
    [{ version: 3, ignored: [] }, /version/],
    [{ version: 1, ignored: [], checks: {} }, /settings need version 2/],
    [{ version: 2, ignored: [], checks: { 'Bad Id': {} } }, /not a check id/],
    [{ version: 2, ignored: [], checks: { 'link-broken': { enabled: 'no' } } }, /enabled: expected a boolean/],
    [{ version: 2, ignored: [], checks: { 'link-broken': { priority: 'urgent' } } }, /priority/],
    [{ version: 1 }, /ignored: expected an array/],
    [{ version: 1, ignored: [], extra: true }, /unknown field "extra"/],
    [{ version: 1, ignored: ['x'] }, /ignored\[0\]: expected an object/],
    [{ version: 1, ignored: [{ id: '', reason: 'r' }] }, /ignored\[0\]\.id/],
    [{ version: 1, ignored: [{ id: 'a', reason: '  ' }] }, /ignored\[0\]\.reason/],
    [{ version: 1, ignored: [{ id: 'a', reason: 'r', at: 1 }] }, /unknown field "at"/],
    [
      {
        version: 1,
        ignored: [
          { id: 'a', reason: 'r' },
          { id: 'a', reason: 's' },
        ],
      },
      /listed twice/,
    ],
  ];
  for (const [input, message] of bad) {
    assert.throws(() => parseAuditIgnores(input), message);
  }
  assert.throws(() => parseAuditIgnoresSource('{broken'), SyntaxError);
  assert.throws(() => validateMetadata('audits', JSON.stringify({ version: 1, ignored: 'no' })), /expected an array/);
});

test('a project may ignore as many findings and pages as it has, with ids and reasons of any length', () => {
  const ignored = Array.from({ length: 12_000 }, (_, index) => ({
    id: `link-broken|src/pages/p${index}.astro|0|${'x'.repeat(2_000)}`,
    reason: 'r'.repeat(2_000),
  }));
  const ignoredPages = Array.from({ length: 3_000 }, (_, index) => ({ file: `src/pages/${'deep/'.repeat(300)}p${index}.astro`, reason: undefined }));
  const read = parseAuditIgnores({ version: 2, ignored, ignoredPages: ignoredPages.map(({ file }) => ({ file })) });
  assert.equal(read.ignored.length, 12_000);
  assert.equal(read.ignoredPages.length, 3_000);
  const more = withIgnoredPage(withIgnore(read, { id: 'one-more', reason: 'y'.repeat(5_000) }), { file: 'src/pages/more.astro', reason: undefined });
  const back = parseAuditIgnoresSource(serializeAuditIgnores(more));
  assert.deepEqual(back.ignored, more.ignored);
  assert.deepEqual(back.ignoredPages, more.ignoredPages);
  assert.equal(back.ignored.at(-1)?.reason?.length, 5_000, 'a long note is kept whole');
});

test('what is written reads back, and edits keep ids unique', () => {
  const text = serializeAuditIgnores(good);
  assert.ok(text.endsWith('\n'));
  assert.deepEqual(parseAuditIgnoresSource(text), good);
  const added = withIgnore(good, { id: 'b', reason: '  Third-party embed  ' });
  assert.deepEqual(
    added.ignored.map((entry) => entry.reason),
    ['Decorative hero', 'Third-party embed'],
  );
  const replaced = withIgnore(added, { id: 'b', reason: 'New reason' });
  assert.equal(replaced.ignored.length, 2);
  assert.equal(replaced.ignored[1]?.reason, 'New reason');
  assert.deepEqual(withoutIgnore(replaced, 'b'), good);
  assert.equal(withIgnore(good, { id: 'c', reason: ' ' }).ignored[1]?.reason, undefined, 'a blank reason is no reason');
});

test('an agent task is bounded where it is built', () => {
  const task = {
    title: 'Fix',
    prompt: 'Do it',
    context: { files: ['src/pages/index.astro'], nodeRefs: [{ file: 'src/pages/index.astro', path: [0] }], findingIds: ['a'] },
  };
  assert.deepEqual(agentTask(task), task);
  assert.throws(() => agentTask({ ...task, title: ' ' }), /title/);
  assert.throws(() => agentTask({ ...task, prompt: 'x'.repeat(AGENT_TASK_LIMITS.promptCharsMax + 1) }), /prompt is bounded/);
  assert.throws(() => agentTask({ ...task, context: { ...task.context, files: ['/abs/file.astro'] } }), /project-relative/);
});

test('version 2 settings: only choices are written, and a check back at its defaults writes nothing', () => {
  const read = parseAuditIgnores({ version: 1, ignored: [] });
  assert.equal(read.version, 2, 'version 1 reads as version 2');
  const chosen = withCheckSetting(read, 'style-layer', { enabled: false, priority: undefined });
  const text = serializeAuditIgnores(chosen);
  assert.deepEqual(JSON.parse(text), { version: 2, ignored: [], checks: { 'style-layer': { enabled: false } } });
  assert.deepEqual(parseAuditIgnoresSource(text), chosen);
  assert.deepEqual(withCheckSetting(chosen, 'style-layer', { enabled: true, priority: undefined }).checks, {}, 'back to its defaults: nothing written');
  assert.equal(serializeAuditIgnores(EMPTY_AUDIT_IGNORES), '{\n  "version": 2,\n  "ignored": []\n}\n', 'defaults are not written');
});

// The retired fields (docs/audits.md): `tokens`, `placeholders` and `customAudits` belonged to checks that moved to the
// project's own lint tools or no longer run. A file an older Stacki wrote still reads, in any shape and either version,
// with every live field intact; the next save drops them. A switch or an ignore for a check that moved (img-alt,
// token-value) is an ordinary live entry and stays.
const RETIRED_CUSTOM = [
  { id: 'todo-comment', name: 'TODO left in markup', scope: 'markup', match: { pattern: 'TODO|FIXME' }, enabled: true },
  { id: 'broken', scope: 'nonsense', match: { pattern: '(a+)+' } },
];

function keysWritten(file: Parameters<typeof serializeAuditIgnores>[0]): readonly string[] {
  const written: unknown = JSON.parse(serializeAuditIgnores(file));
  assert.ok(typeof written === 'object' && written !== null, 'the writer writes an object');
  return Object.keys(written);
}

test('mixed: live fields read intact beside retired ones, and the next save drops only the retired ones', () => {
  const live = {
    version: 2,
    ignored: [{ id: 'token-value|src/styles/a.css|-|.a { padding: 12px }', reason: 'On purpose' }],
    ignoredPages: [{ file: 'src/pages/legal.astro' }],
    checks: { 'token-value': { enabled: false }, 'img-alt': { priority: 'high' } },
  };
  const file = parseAuditIgnores({
    ...live,
    tokens: { properties: ['gap', 'padding*'], colors: true, px: 1, allowedUnits: ['em', 'nonsense'] },
    placeholders: ['lorem ipsum', '', 42],
    customAudits: RETIRED_CUSTOM,
  });
  assert.deepEqual(file.ignored, live.ignored);
  assert.deepEqual(file.ignoredPages, [{ file: 'src/pages/legal.astro', reason: undefined }]);
  assert.deepEqual(file.checks, { 'token-value': { enabled: false, priority: undefined }, 'img-alt': { enabled: true, priority: 'high' } });
  assert.equal(file.retiredCustomAudits, true, 'the parser notes only that there is something to say');
  assert.equal(hasRetiredCustomAudits(file), true);
  const saved = serializeAuditIgnores(withCheckSetting(file, 'style-layer', { enabled: false, priority: undefined }));
  assert.deepEqual(JSON.parse(saved), {
    ...live,
    checks: { ...live.checks, 'style-layer': { enabled: false } },
  });
  assert.deepEqual(keysWritten(file), ['version', 'ignored', 'ignoredPages', 'checks'], 'a save with no other change drops them too');
  const reread = parseAuditIgnoresSource(saved);
  assert.equal(reread.retiredCustomAudits, undefined, 'once saved, nothing is left to say');
  assert.equal(hasRetiredCustomAudits(reread), false);
});

test('a file with only retired fields reads as the defaults and saves without them', () => {
  const file = parseAuditIgnoresSource('{"version":2,"ignored":[],"tokens":{"px":true},"placeholders":["lorem"]}');
  assert.deepEqual(file, EMPTY_AUDIT_IGNORES, 'tokens and placeholders leave no trace: nothing is said about them');
  assert.equal(serializeAuditIgnores(file), '{\n  "version": 2,\n  "ignored": []\n}\n');
  assert.doesNotThrow(() => validateMetadata('audits', '{"version":2,"ignored":[],"customAudits":[{"id":"x"}]}'));
});

test('malformed retired fields never break the file: any JSON value reads and is never judged', () => {
  // Written as JSON text, as a hand-edited file would hold it (JSON's null included).
  const shapes: unknown = JSON.parse('[null, "x", 42, false, [], {}, [null, "oops", { "pattern": "(" }], { "nested": { "deep": [1, 2] } }]');
  assert.ok(Array.isArray(shapes), 'the shapes are a list');
  const list: readonly unknown[] = shapes;
  for (const shape of list) {
    for (const key of ['tokens', 'placeholders', 'customAudits']) {
      const file = parseAuditIgnores({ version: 2, ignored: [{ id: 'a' }], [key]: shape });
      assert.deepEqual(file.ignored, [{ id: 'a', reason: undefined }], `${key}: ${JSON.stringify(shape)} costs no live field`);
      assert.deepEqual(keysWritten(file), ['version', 'ignored'], `${key}: ${JSON.stringify(shape)} is dropped on save`);
    }
  }
  // Only custom audits that hold something are news: absent or an empty list says nothing.
  assert.equal(parseAuditIgnores({ version: 2, ignored: [], customAudits: [] }).retiredCustomAudits, undefined, 'an empty list says nothing');
  assert.equal(parseAuditIgnores({ version: 2, ignored: [], customAudits: 'x' }).retiredCustomAudits, true, 'any other value is worth a word');
  assert.equal(parseAuditIgnores({ version: 2, ignored: [], customAudits: {} }).retiredCustomAudits, true);
  assert.equal(EMPTY_AUDIT_IGNORES.retiredCustomAudits, undefined);
  assert.equal(hasRetiredCustomAudits(EMPTY_AUDIT_IGNORES), false);
  // A retired name is tolerated; a field that never existed is still refused.
  assert.throws(() => parseAuditIgnores({ version: 2, ignored: [], customAudit: [] }), /unknown field "customAudit"/);
});

test('version 1 files read as today; retired fields in one are tolerated, checks are not', () => {
  const versionOne = parseAuditIgnoresSource('{"version":1,"ignored":[{"id":"a","reason":"Kept"}]}');
  assert.deepEqual(versionOne, { ...EMPTY_AUDIT_IGNORES, ignored: [{ id: 'a', reason: 'Kept' }] }, 'ignores migrate as before');
  assert.ok(serializeAuditIgnores(versionOne).startsWith('{\n  "version": 2,'), 'written back as version 2');
  const withRetired = parseAuditIgnoresSource('{"version":1,"ignored":[{"id":"a"}],"placeholders":[],"customAudits":[{"id":"x"}]}');
  assert.deepEqual(withRetired.ignored, [{ id: 'a', reason: undefined }]);
  assert.equal(withRetired.retiredCustomAudits, true);
  assert.deepEqual(keysWritten(withRetired), ['version', 'ignored']);
  assert.throws(() => parseAuditIgnoresSource('{"version":1,"ignored":[],"checks":{}}'), /settings need version 2/);
});

// Whole-page ignores: an optional list beside the per-finding one. Old files read
// unchanged and write back without the key; bad entries are refused by field; add
// and remove touch only their entry and keep the order; the ignore list groups
// every entry by file, keeps stale ones, and a finding's own reason beats its page's.

const withPage = { ...good, ignoredPages: [{ file: 'src/pages/legal.astro', reason: 'Lawyers own the copy' }] };

test('page entries round-trip, and a file without them reads and writes as before', () => {
  assert.deepEqual(parseAuditIgnores(withPage), withPage);
  assert.deepEqual(parseAuditIgnoresSource(serializeAuditIgnores(withPage)), withPage);
  assert.equal(serializeAuditIgnores(good).includes('ignoredPages'), false, 'nothing to say, nothing written');
  assert.deepEqual(parseAuditIgnoresSource('{ "version": 1, "ignored": [] }').ignoredPages, []);
});

test('bad page entries are refused with the field named', () => {
  const bad = (pages: unknown) => () => parseAuditIgnores({ ...good, ignoredPages: pages });
  assert.throws(bad('x'), /ignoredPages: expected an array/);
  assert.throws(bad([1]), /ignoredPages\[0\]: expected an object/);
  assert.throws(bad([{ file: '', reason: 'r' }]), /ignoredPages\[0\]\.file/);
  assert.throws(bad([{ file: '/abs.astro', reason: 'r' }]), /ignoredPages\[0\]\.file/);
  assert.throws(bad([{ file: 'a.astro', reason: ' ' }]), /ignoredPages\[0\]\.reason/);
  assert.throws(bad([{ file: 'a.astro', reason: 'r', extra: 1 }]), /unknown field "extra"/);
  assert.throws(
    bad([
      { file: 'a.astro', reason: 'r' },
      { file: 'a.astro', reason: 's' },
    ]),
    /a file is listed twice/,
  );
});

test('ignoring and unignoring a page touch only that entry', () => {
  const first = withIgnoredPage(good, { file: 'a.astro', reason: ' one ' });
  const second = withIgnoredPage(first, { file: 'b.astro', reason: 'two' });
  assert.deepEqual(second.ignoredPages, [
    { file: 'a.astro', reason: 'one' },
    { file: 'b.astro', reason: 'two' },
  ]);
  assert.deepEqual(
    withIgnoredPage(second, { file: 'a.astro', reason: 'again' }).ignoredPages.map((page) => page.file),
    ['b.astro', 'a.astro'],
    'replaced, moved last',
  );
  const without = withoutIgnoredPage(second, 'a.astro');
  assert.deepEqual(without.ignoredPages, [{ file: 'b.astro', reason: 'two' }]);
  assert.deepEqual(without.ignored, good.ignored, 'finding-level ignores stay');
  assert.deepEqual(withoutIgnoredPage(without, 'missing.astro'), without);
  assert.equal(withIgnoredPage(good, { file: 'a.astro', reason: ' ' }).ignoredPages[0]?.reason, undefined, 'a blank reason is no reason');
  assert.deepEqual(withoutAnyIgnores({ ...withPage, checks: { x: { enabled: false, priority: undefined } } }).checks, {
    x: { enabled: false, priority: undefined },
  });
  assert.equal(ignoredEntryCount(withoutAnyIgnores(withPage)), 0);
});

const found = (id: string, file: string) => ({ id, file, detail: `detail ${id}` });

test('a page silences every finding in it; a finding keeps its own reason', () => {
  const alt = found('img-alt|src/pages/legal.astro|0|a', 'src/pages/legal.astro');
  const link = found('link-text|src/pages/legal.astro|1|b', 'src/pages/legal.astro');
  const other = found('x|src/pages/home.astro|0|c', 'src/pages/home.astro');
  const findings = [alt, link, other];
  const file = { ...withPage, ignored: [{ id: link.id, reason: 'mine' }] };
  const reasons = ignoreReasons(findings, file);
  assert.equal(reasons.get(alt.id)?.reason, 'Lawyers own the copy');
  assert.equal(reasons.get(link.id)?.reason, 'mine');
  assert.equal(reasons.has(other.id), false, 'another page is untouched');
  assert.equal(ignoredEntryCount(file), 2);
});

test('the ignored list groups by file and keeps stale entries removable', () => {
  const findings = [found('img-alt|src/pages/legal.astro|0|a', 'src/pages/legal.astro')];
  const file = {
    ...good,
    ignored: [
      { id: 'img-alt|src/pages/legal.astro|0|a', reason: 'live' },
      { id: 'img-alt|src/pages/gone.astro|3|old', reason: 'moved' },
    ],
    ignoredPages: [
      { file: 'src/pages/legal.astro', reason: 'whole' },
      { file: 'src/pages/deleted.astro', reason: 'stale page' },
    ],
  };
  const groups = ignoredGroups(findings, file);
  assert.deepEqual(
    groups.map((group) => [group.file, group.page?.count, group.findings.map((row) => row.live)]),
    [
      ['src/pages/deleted.astro', 0, []],
      ['src/pages/gone.astro', undefined, [false]],
      ['src/pages/legal.astro', 1, [true]],
    ],
  );
  assert.equal(groups[1]?.findings[0]?.label, 'old', 'a stale entry is named from its id');
  assert.deepEqual(ignoredGroups([], EMPTY_AUDIT_IGNORES), []);
});

// Ignoring needs no reason. A plain ignore is written without the key, reads back as
// undefined, and is still an ignore; files written while a reason was required keep
// theirs; a reason that is present must still say something and stay in bounds.
test('an ignore without a reason is written without the field and reads back as ignored', () => {
  const plain = withIgnore(EMPTY_AUDIT_IGNORES, { id: 'img-alt|src/pages/index.astro|0.1|a', reason: undefined });
  assert.deepEqual(plain.ignored, [{ id: 'img-alt|src/pages/index.astro|0.1|a', reason: undefined }]);
  const text = serializeAuditIgnores(withIgnoredPage(plain, { file: 'src/pages/legal.astro', reason: undefined }));
  assert.deepEqual(JSON.parse(text), {
    version: 2,
    ignored: [{ id: 'img-alt|src/pages/index.astro|0.1|a' }],
    ignoredPages: [{ file: 'src/pages/legal.astro' }],
  });
  assert.equal(text.includes('reason'), false, 'no reason, no key');
  const read = parseAuditIgnoresSource(text);
  assert.equal(read.ignored[0]?.reason, undefined);
  assert.equal(read.ignoredPages[0]?.reason, undefined);
  const findings = [found('img-alt|src/pages/index.astro|0.1|a', 'src/pages/index.astro'), found('x|src/pages/legal.astro|0|b', 'src/pages/legal.astro')];
  const reasons = ignoreReasons(findings, read);
  assert.deepEqual(
    [...reasons.entries()],
    [
      ['img-alt|src/pages/index.astro|0.1|a', { reason: undefined }],
      ['x|src/pages/legal.astro|0|b', { reason: undefined }],
    ],
    'both are ignored, neither has a note',
  );
  assert.deepEqual(
    ignoredGroups(findings, read).map((group) => group.page?.reason ?? group.findings[0]?.reason),
    [undefined, undefined],
  );
});

test('files with reasons still parse and keep them; a present reason must say something', () => {
  const old = '{ "version": 2, "ignored": [{ "id": "a", "reason": "Decorative" }, { "id": "b" }], "ignoredPages": [{ "file": "x.astro", "reason": "Legal" }] }';
  const read = parseAuditIgnoresSource(old);
  assert.deepEqual(read.ignored, [
    { id: 'a', reason: 'Decorative' },
    { id: 'b', reason: undefined },
  ]);
  assert.deepEqual(read.ignoredPages, [{ file: 'x.astro', reason: 'Legal' }]);
  const written: unknown = JSON.parse(serializeAuditIgnores(read));
  assert.deepEqual(
    written,
    { version: 2, ignored: [{ id: 'a', reason: 'Decorative' }, { id: 'b' }], ignoredPages: [{ file: 'x.astro', reason: 'Legal' }] },
    'written back as read',
  );
  assert.equal(parseAuditIgnores({ version: 1, ignored: [{ id: 'v1', reason: 'old' }] }).ignored[0]?.reason, 'old', 'version 1 reasons are kept');
  assert.throws(() => parseAuditIgnores({ version: 2, ignored: [{ id: 'a', reason: 3 }] }), /ignored\[0\]\.reason: expected a non-empty string when present/);
  assert.throws(() => parseAuditIgnores({ version: 2, ignored: [{ id: 'a', reason: '' }] }), /ignored\[0\]\.reason/);
  assert.throws(
    () => parseAuditIgnores({ version: 2, ignored: [{ id: 'a' }], ignoredPages: [{ file: 'x.astro', reason: false }] }),
    /ignoredPages\[0\]\.reason/,
  );
  // A reason given while ignoring is kept, and ignoring again with none clears it.
  const noted = withIgnore(read, { id: 'b', reason: 'Kept on purpose' });
  assert.equal(noted.ignored.find((entry) => entry.id === 'b')?.reason, 'Kept on purpose');
  assert.equal(withIgnore(noted, { id: 'b', reason: undefined }).ignored.find((entry) => entry.id === 'b')?.reason, undefined);
});
