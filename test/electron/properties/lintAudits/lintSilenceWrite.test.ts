// Goal: a silence written from the panel is the tool's own comment, in the one form valid where the finding's line is,
// and taking it back gives the file exactly as it was (docs/lint-audits.md, "Silencing"). The forms were checked
// against ESLint 10.16 with eslint-plugin-astro 3.2, Oxlint 1.97, Stylelint 18.2 and Astro's compiler: `{/* */}` in
// markup (renders nothing), `/* */` in a markup expression, `//` in code, `/* */` in CSS, a disable and enable around
// an element whose attribute line holds the finding (no comment is valid inside a tag for both Astro and ESLint).
// The negative space: a line in a string, a template, `<pre>`, markup Oxlint or Stylelint does not read, a file kind
// no tool reads; each is `unsupported`, never a guess.
// Methodology: hand-written sources through silencedText (pure), then the scanner and withoutSilence from the contract.
import assert from 'node:assert/strict';
import test from 'node:test';
import { silencedText } from '#dist/electron/properties/lintAudits/lintSilenceWrite.js';
import { silencesIn, withoutSilence } from '#dist/shared/properties/lintAudits/lintSilences.js';

const VIDEO = `---
const { src } = Astro.props;
const items = ['a.png'];
const copy = \`one
two\`;
---
<section>
  <video src={src} controls></video>
  {items.map((item) => (
    <img src={item} />
  ))}
  <span
    tabindex="3"
  >x</span>
  <pre>
  keep
  </pre>
</section>
<script>
  debugger;
</script>
<style>
  .a { color: #fff; }
</style>
`;

const RULE = 'astro/jsx-a11y/media-has-caption';

function line(text: string, number: number): string {
  return text.split('\n')[number - 1] ?? '';
}

function written(
  text: string,
  request: {
    readonly tool: 'eslint' | 'oxlint' | 'stylelint';
    readonly ruleId: string;
    readonly file: string;
    readonly line: number;
    readonly scope: 'line' | 'file';
    readonly reason?: string;
  },
): string {
  const result = silencedText(text, request);
  assert.ok(result.ok, `expected a place for ${request.tool} at ${request.file}:${request.line}, got ${JSON.stringify(result)}`);
  return result.value;
}

/** Written, read back as a silence that reaches the finding's line, and taken back to the original bytes. */
function roundTrip(text: string, request: Parameters<typeof written>[1], findingLineAfter: number): string {
  const after = written(text, request);
  const silences = silencesIn(after, request.file, request.tool).filter((silence) => silence.ruleId === request.ruleId);
  assert.equal(silences.length, 1, 'one silence is read back');
  const [silence] = silences;
  assert.ok(silence !== undefined);
  assert.ok(silence.fromLine <= findingLineAfter, 'it starts at or before the finding');
  assert.ok(silence.toLine === undefined || silence.toLine >= findingLineAfter, 'and reaches it');
  assert.equal(silence.reason, request.reason);
  const back = withoutSilence(after, silence);
  assert.ok(back.ok);
  assert.equal(back.value, text, 'Restore gives back the file exactly');
  return after;
}

test('just this spot, in markup: an expression comment on its own line, at the line’s indentation', () => {
  const after = roundTrip(
    VIDEO,
    { tool: 'eslint', ruleId: RULE, file: 'src/components/Video.astro', line: 8, scope: 'line', reason: 'Captions come from the CMS' },
    9,
  );
  assert.equal(line(after, 8), `  {/* eslint-disable-next-line ${RULE} -- Captions come from the CMS */}`);
  assert.equal(line(after, 9), '  <video src={src} controls></video>');
});

test('just this spot, in an expression’s code: a block comment, which the expression holds', () => {
  const after = roundTrip(VIDEO, { tool: 'eslint', ruleId: 'astro/jsx-a11y/alt-text', file: 'src/components/Video.astro', line: 10, scope: 'line' }, 11);
  assert.equal(line(after, 10), '    /* eslint-disable-next-line astro/jsx-a11y/alt-text */');
});

test('just this spot, on an attribute’s own line: the element is wrapped in a disable and an enable', () => {
  const after = roundTrip(
    VIDEO,
    { tool: 'eslint', ruleId: 'astro/jsx-a11y/tabindex-no-positive', file: 'src/components/Video.astro', line: 13, scope: 'line' },
    14,
  );
  assert.equal(line(after, 12), '  {/* eslint-disable astro/jsx-a11y/tabindex-no-positive */}');
  assert.equal(line(after, 13), '  <span');
  assert.equal(line(after, 15), '  >x</span>');
  assert.equal(line(after, 16), '  {/* eslint-enable astro/jsx-a11y/tabindex-no-positive */}');
});

test('just this spot, in code: a line comment in the frontmatter and in a script', () => {
  const front = roundTrip(VIDEO, { tool: 'eslint', ruleId: 'no-unused-vars', file: 'src/components/Video.astro', line: 3, scope: 'line' }, 4);
  assert.equal(line(front, 3), '// eslint-disable-next-line no-unused-vars');
  const script = roundTrip(
    VIDEO,
    { tool: 'oxlint', ruleId: 'no-debugger', file: 'src/components/Video.astro', line: 20, scope: 'line', reason: 'Kept while we debug' },
    21,
  );
  assert.equal(line(script, 20), '  // oxlint-disable-next-line no-debugger -- Kept while we debug');
});

test('just this spot, in CSS: a block comment in a <style> and in a stylesheet', () => {
  const style = roundTrip(VIDEO, { tool: 'stylelint', ruleId: 'color-no-hex', file: 'src/components/Video.astro', line: 23, scope: 'line' }, 24);
  assert.equal(line(style, 23), '  /* stylelint-disable-next-line color-no-hex */');
  const sheet = roundTrip('.a {\n  color: #fff;\n}\n', { tool: 'stylelint', ruleId: 'color-no-hex', file: 'src/styles/a.css', line: 2, scope: 'line' }, 3);
  assert.equal(line(sheet, 2), '  /* stylelint-disable-next-line color-no-hex */');
});

test('no safe spot is refused, never guessed', () => {
  const refused: readonly (readonly [string, Parameters<typeof silencedText>[1]])[] = [
    ['inside a template literal', { tool: 'eslint', ruleId: 'x', file: 'src/components/Video.astro', line: 5, scope: 'line' }],
    ['inside <pre>, where a new line would render', { tool: 'eslint', ruleId: 'x', file: 'src/components/Video.astro', line: 16, scope: 'line' }],
    ['markup Oxlint does not read', { tool: 'oxlint', ruleId: 'x', file: 'src/components/Video.astro', line: 8, scope: 'line' }],
    ['markup Stylelint does not read (a style attribute)', { tool: 'stylelint', ruleId: 'x', file: 'src/components/Video.astro', line: 8, scope: 'line' }],
    ['ESLint in a <style>', { tool: 'eslint', ruleId: 'x', file: 'src/components/Video.astro', line: 23, scope: 'line' }],
    ['a file kind no tool reads', { tool: 'eslint', ruleId: 'x', file: 'README.md', line: 1, scope: 'line' }],
    ['a JSX line that starts markup', { tool: 'eslint', ruleId: 'x', file: 'src/A.tsx', line: 2, scope: 'line' }],
    ['a line past the end', { tool: 'eslint', ruleId: 'x', file: 'src/a.js', line: 40, scope: 'line' }],
  ];
  const sources: Readonly<Record<string, string>> = {
    'README.md': '# x\n',
    'src/A.tsx': 'export const A = () => (\n  <img src="a" />\n);\n',
    'src/a.js': 'a();\n',
  };
  for (const [why, request] of refused) {
    const result = silencedText(sources[request.file] ?? VIDEO, request);
    assert.equal(result.ok, false, why);
    if (!result.ok) {
      assert.ok(result.error.code === 'unsupported' || result.error.code === 'changed', why);
    }
  }
});

test('this whole file: where each tool starts reading', () => {
  const eslint = roundTrip(VIDEO, { tool: 'eslint', ruleId: RULE, file: 'src/components/Video.astro', line: 8, scope: 'file', reason: 'Background videos' }, 9);
  assert.equal(line(eslint, 2), `/* eslint-disable ${RULE} -- Background videos */`, 'the frontmatter, which ESLint reads with the markup');
  assert.doesNotMatch(eslint, /<script>\n {2}\/\*/, 'not the script, read apart, where an unused comment would itself be reported');
  const script = roundTrip(VIDEO, { tool: 'eslint', ruleId: 'no-debugger', file: 'src/components/Video.astro', line: 20, scope: 'file' }, 21);
  assert.match(script, /<script>\n {2}\/\* eslint-disable no-debugger \*\/\n {2}debugger;/, 'a finding in a script: the start of that script');
  assert.equal(line(script, 2), 'const { src } = Astro.props;', 'and not the frontmatter');
  const bare = '<video src="a.mp4"></video>\n';
  assert.equal(
    written(bare, { tool: 'eslint', ruleId: RULE, file: 'src/A.astro', line: 1, scope: 'file' }),
    `---\n/* eslint-disable ${RULE} */\n---\n${bare}`,
    'a frontmatter is added',
  );
  const style = written(VIDEO, { tool: 'stylelint', ruleId: 'color-no-hex', file: 'src/components/Video.astro', line: 24, scope: 'file' });
  assert.match(style, /<style>\n {2}\/\* stylelint-disable color-no-hex \*\/\n/, 'Stylelint: the first <style>, whose range runs to the end');
  assert.equal(silencedText(bare, { tool: 'stylelint', ruleId: 'x', file: 'src/A.astro', line: 1, scope: 'file' }).ok, false, 'no <style>, no place');
  assert.equal(
    written('@charset "utf-8";\n.a { color: #fff; }\n', { tool: 'stylelint', ruleId: 'color-no-hex', file: 'a.css', line: 2, scope: 'file' }),
    '@charset "utf-8";\n/* stylelint-disable color-no-hex */\n.a { color: #fff; }\n',
    'after @charset, which must come first',
  );
  assert.equal(
    written('#!/usr/bin/env node\nalert(1);\n', { tool: 'eslint', ruleId: 'no-alert', file: 'bin/a.mjs', line: 2, scope: 'file' }),
    '#!/usr/bin/env node\n/* eslint-disable no-alert */\nalert(1);\n',
    'after a shebang',
  );
});

test('a file with Windows line endings keeps them', () => {
  const crlf = '<section>\r\n  <video src="a.mp4"></video>\r\n</section>\r\n';
  const after = written(crlf, { tool: 'eslint', ruleId: RULE, file: 'src/A.astro', line: 2, scope: 'line' });
  assert.equal(after, `<section>\r\n  {/* eslint-disable-next-line ${RULE} */}\r\n  <video src="a.mp4"></video>\r\n</section>\r\n`);
});
