// Goal: what a project's disable comments silence is read exactly as ESLint, Oxlint and Stylelint read them, and taking
// one rule back out removes exactly that rule (docs/lint-audits.md, "Silencing"). Comments written by hand count as much
// as Stacki's: every form a person or an AI writes (`//`, `/* */`, `{/* */}`, `<!-- -->`), a list of rules, a reason
// after ` -- `, a range closed by `-enable`, a whole file with one comment per block. The negative space: a line comment
// `// eslint-disable` (which the tools pass over), a comment naming another tool, a removal whose comment is gone, and
// the request and reply parsers refusing a reason that would end its comment, a comma in a rule, a line 0.
// Methodology: hand-written sources through the pure functions (lintSilences.ts) and the contract parsers.
import assert from 'node:assert/strict';
import test from 'node:test';
import { directiveText, lintDirectives, silenceReason, silencesIn, withoutSilence } from '#dist/shared/properties/lintAudits/lintSilences.js';
import { parseLintOperation } from '#dist/shared/properties/lintAudits/lintAuditsRequests.js';
import { parseLintRun, parseLintSilence } from '#dist/shared/properties/lintAudits/lintAuditsReplies.js';

// A comment that names no rule, which the policy scan rightly refuses in Stacki's own code: built here, never written.
const BLANKET = ['// eslint', 'disable-next-line'].join('-');

const ASTRO = `---
/* eslint-disable astro/jsx-a11y/alt-text -- Decorative images */
const items = ['a.png'];
---
<section>
  {/* eslint-disable-next-line astro/jsx-a11y/media-has-caption -- Captions come from the CMS */}
  <video src="x.mp4"></video>
  {/* eslint-disable astro/jsx-a11y/tabindex-no-positive */}
  <span
    tabindex="3"
  >x</span>
  {/* eslint-enable astro/jsx-a11y/tabindex-no-positive */}
  <!-- eslint-disable-next-line astro/jsx-a11y/anchor-has-content, astro/jsx-a11y/anchor-is-valid -->
  <a></a>
</section>
<script>
  /* eslint-disable astro/jsx-a11y/alt-text */
  ${BLANKET}
  debugger;
  // eslint-disable no-console
  console.log(1); // oxlint-disable-line no-console
</script>
<style>
  /* stylelint-disable-next-line color-no-hex -- Brand color */
  .a { color: #fff; }
</style>
`;

test('every disable comment in an .astro file is read, in each form, with its rules and reason', () => {
  const eslint = silencesIn(ASTRO, 'src/components/Video.astro', 'eslint');
  const byRule = (ruleId: string | undefined) => eslint.filter((silence) => silence.ruleId === ruleId);
  const [whole] = byRule('astro/jsx-a11y/alt-text');
  assert.deepEqual(whole, {
    tool: 'eslint',
    file: 'src/components/Video.astro',
    ruleId: 'astro/jsx-a11y/alt-text',
    reason: 'Decorative images',
    kind: 'file',
    lines: [2, 17],
    fromLine: 1,
  });
  assert.equal(byRule('astro/jsx-a11y/alt-text').length, 1, 'the frontmatter and the script block are one whole-file silence');
  assert.deepEqual(byRule('astro/jsx-a11y/media-has-caption'), [
    {
      tool: 'eslint',
      file: 'src/components/Video.astro',
      ruleId: 'astro/jsx-a11y/media-has-caption',
      reason: 'Captions come from the CMS',
      kind: 'spot',
      lines: [6],
      fromLine: 7,
      toLine: 7,
    },
  ]);
  const [range] = byRule('astro/jsx-a11y/tabindex-no-positive');
  assert.equal(range?.kind, 'range');
  assert.deepEqual(range?.lines, [8, 12], 'a range is its disable and the enable that names the rule');
  assert.equal(range?.toLine, 12);
  assert.equal(byRule('astro/jsx-a11y/anchor-has-content')[0]?.kind, 'spot', 'an HTML comment a person wrote counts');
  assert.equal(byRule('astro/jsx-a11y/anchor-is-valid')[0]?.lines[0], 13, 'each rule of a list is its own silence');
  const every = byRule(undefined);
  assert.equal(every.length, 1, 'a comment naming no rule silences every rule');
  assert.equal(every[0]?.fromLine, 19);
  assert.equal(byRule('no-console').length, 0, 'the tools pass over `// eslint-disable`: it silences nothing');
  assert.equal(
    eslint.some((silence) => silence.tool !== 'eslint'),
    false,
    'only the asked tool',
  );
  const oxlint = silencesIn(ASTRO, 'src/components/Video.astro', 'oxlint');
  assert.deepEqual(
    oxlint.map((silence) => [silence.ruleId, silence.kind, silence.fromLine]),
    [['no-console', 'spot', 21]],
    'a `-disable-line` silences its own line',
  );
  const stylelint = silencesIn(ASTRO, 'src/components/Video.astro', 'stylelint');
  assert.deepEqual(
    stylelint.map((silence) => [silence.ruleId, silence.reason, silence.fromLine]),
    [['color-no-hex', 'Brand color', 25]],
  );
});

test('a disable further down with no enable silences the rest of the file, not the whole of it', () => {
  const text = '.a { color: red; }\n/* stylelint-disable color-no-hex */\n.b { color: #fff; }\n';
  const [rest] = silencesIn(text, 'src/a.css', 'stylelint');
  assert.equal(rest?.kind, 'rest');
  assert.equal(rest?.fromLine, 2);
  const top = silencesIn(`@charset "utf-8";\n${text.slice(text.indexOf('/*'))}`, 'src/a.css', 'stylelint');
  assert.equal(top[0]?.kind, 'file', 'only an @charset before it: still the whole file');
});

test('a bare enable closes the range and stays in place', () => {
  const text = 'a();\n/* eslint-disable no-alert */\nalert(1);\n/* eslint-enable */\n';
  const [range] = silencesIn(text, 'src/a.js', 'eslint');
  assert.deepEqual(range?.lines, [2], 'the bare enable may close other rules too, so it is not part of the silence');
  assert.equal(range?.toLine, 4);
});

test('taking a rule back removes exactly it: from a list, a whole comment, a range, every block', () => {
  const list = withoutSilence(ASTRO, { tool: 'eslint', ruleId: 'astro/jsx-a11y/anchor-has-content', lines: [13] });
  assert.ok(list.ok);
  assert.match(list.value, /<!-- eslint-disable-next-line astro\/jsx-a11y\/anchor-is-valid -->/, 'the other rule stays');
  assert.equal(list.value.split('\n').length, ASTRO.split('\n').length, 'the comment keeps its line');
  const spot = withoutSilence(ASTRO, { tool: 'eslint', ruleId: 'astro/jsx-a11y/media-has-caption', lines: [6] });
  assert.ok(spot.ok);
  assert.equal(spot.value, ASTRO.replace('  {/* eslint-disable-next-line astro/jsx-a11y/media-has-caption -- Captions come from the CMS */}\n', ''));
  const range = withoutSilence(ASTRO, { tool: 'eslint', ruleId: 'astro/jsx-a11y/tabindex-no-positive', lines: [8, 12] });
  assert.ok(range.ok);
  assert.doesNotMatch(range.value, /tabindex-no-positive/, 'the disable and its enable both go');
  const whole = withoutSilence(ASTRO, { tool: 'eslint', ruleId: 'astro/jsx-a11y/alt-text', lines: [2, 17] });
  assert.ok(whole.ok);
  assert.doesNotMatch(whole.value, /alt-text/, 'every block of a whole-file silence');
  const every = withoutSilence(ASTRO, { tool: 'eslint', lines: [18] });
  assert.ok(every.ok);
  assert.doesNotMatch(every.value, /\/\/ eslint-disable-next-line\n/);
  const trailing = withoutSilence(ASTRO, { tool: 'oxlint', ruleId: 'no-console', lines: [21] });
  assert.ok(trailing.ok);
  assert.match(trailing.value, /\n {2}console\.log\(1\);\n/, 'a comment after code goes with the space before it');
  assert.equal(silencesIn(whole.value, 'x.astro', 'eslint').length, silencesIn(ASTRO, 'x.astro', 'eslint').length - 1, 'nothing else changed');
});

test('a removal whose comment is not there any more is refused, and changes nothing', () => {
  assert.deepEqual(withoutSilence(ASTRO, { tool: 'eslint', ruleId: 'astro/jsx-a11y/media-has-caption', lines: [7] }), { ok: false, error: 'missing' });
  assert.deepEqual(withoutSilence(ASTRO, { tool: 'stylelint', ruleId: 'astro/jsx-a11y/media-has-caption', lines: [6] }), { ok: false, error: 'missing' });
  assert.deepEqual(withoutSilence(ASTRO, { tool: 'eslint', ruleId: 'no-such-rule', lines: [6] }), { ok: false, error: 'missing' });
  assert.deepEqual(withoutSilence(ASTRO, { tool: 'eslint', lines: [6] }), { ok: false, error: 'missing' }, 'without a rule, only a comment naming none');
});

test('an HTML comment ends at `--!>` too, as it does at `-->`', () => {
  const text = '<!-- eslint-disable-next-line a --!>\n<a></a>\n<!-- eslint-disable-next-line b -->\n';
  assert.deepEqual(
    lintDirectives(text).map((directive) => [directive.rules, directive.line]),
    [
      [['a'], 1],
      [['b'], 3],
    ],
  );
  const [top] = silencesIn('<!-- note --!>\n<!-- eslint-disable a -->\n', 'src/a.astro', 'eslint');
  assert.equal(top?.kind, 'file', 'only a comment before it');
  assert.equal(silenceReason('a --!> b'), 'a - -!> b');
});

test('`<SCRIPT>` and `<Style>` open a block as their lowercase forms do', () => {
  for (const [script, style] of [
    ['script', 'style'],
    ['SCRIPT', 'Style'],
  ]) {
    const text = `/* eslint-disable a */\nx();\n<${script}>\n  /* eslint-disable a */\n</${script}>\n<${style}>\n  /* eslint-disable a */\n</${style}>\n`;
    const silences = silencesIn(text, 'src/a.astro', 'eslint');
    assert.deepEqual(
      silences.map((silence) => [silence.kind, silence.lines]),
      [['file', [1, 4, 7]]],
      script,
    );
    const [leading] = silencesIn(`<${script}>\n  /* eslint-disable a */\n</${script}>\n`, 'src/a.astro', 'eslint');
    assert.equal(leading?.kind, 'file', script);
  }
});

test('the comment text, and a reason made safe for a comment', () => {
  assert.equal(directiveText('eslint', 'disable-next-line', ['a', 'b'], 'why'), 'eslint-disable-next-line a, b -- why');
  assert.equal(directiveText('stylelint', 'disable', [], undefined), 'stylelint-disable');
  assert.equal(silenceReason('  two\nlines */ and --> end '), 'two lines * / and - -> end');
  assert.equal(silenceReason(' \n '), undefined);
  const [directive] = lintDirectives(`/* ${directiveText('eslint', 'disable', ['x'], silenceReason('a */ b'))} */`);
  assert.deepEqual(directive?.rules, ['x']);
  assert.equal(directive?.reason, 'a * / b', 'the made-safe reason reads back whole');
});

test('the silence operations and replies are parsed at the boundary, the bad shapes refused', () => {
  const silence = { kind: 'silence', tool: 'eslint', ruleId: 'astro/jsx-a11y/alt-text', file: 'src/a.astro', line: 3, scope: 'line', reason: 'Decorative' };
  assert.deepEqual(parseLintOperation(silence), silence);
  const plain = { kind: silence.kind, tool: silence.tool, ruleId: silence.ruleId, file: silence.file, line: silence.line, scope: silence.scope };
  assert.deepEqual(parseLintOperation(plain), plain, 'the reason is optional');
  const refused: readonly (readonly [string, unknown])[] = [
    ['Lighthouse has no comments', { ...silence, tool: 'lighthouse' }],
    ['a comma splits the list', { ...silence, ruleId: 'a,b' }],
    ['a line is 1 or more', { ...silence, line: 0 }],
    ['a line is whole', { ...silence, line: 1.5 }],
    ['the scope is line or file', { ...silence, scope: 'project' }],
    ['a reason never ends its comment', { ...silence, reason: 'a */ b' }],
    ['a reason never ends an HTML comment', { ...silence, reason: 'a --> b' }],
    ['`--!>` ends an HTML comment too', { ...silence, reason: 'a --!> b' }],
    ['a reason is one line', { ...silence, reason: 'a\nb' }],
    ['an empty reason is left out', { ...silence, reason: '  ' }],
    ['the file stays in the project', { ...silence, file: '../a.astro' }],
    ['an unsilence names its lines', { kind: 'unsilence', tool: 'eslint', file: 'src/a.astro', lines: [] }],
  ];
  for (const [why, input] of refused) {
    assert.throws(() => parseLintOperation(input), Error, why);
  }
  const unsilence = { kind: 'unsilence', tool: 'stylelint', file: 'src/a.css', lines: [1, 9] };
  assert.deepEqual(parseLintOperation(unsilence), unsilence, 'without a rule: the comments that name none');
  const reply = {
    tool: 'eslint',
    file: 'src/a.astro',
    kind: 'range',
    lines: [2, 4],
    fromLine: 2,
    toLine: 4,
    ruleId: 'x',
    reason: 'Any */ text the person wrote',
  };
  assert.deepEqual(parseLintSilence(reply), reply, 'a reason read from a file is the person’s text, as written');
  assert.throws(() => parseLintSilence({ ...reply, toLine: 1 }), /ends after it starts/);
  assert.throws(() => parseLintSilence({ ...reply, kind: 'block' }), /unknown silence kind/);
  assert.throws(
    () => parseLintRun({ tool: 'eslint', scope: { kind: 'project' }, runId: 1, findings: [], fileCount: 0, tookMs: 0 }),
    Error,
    'a run says what it silences',
  );
});
