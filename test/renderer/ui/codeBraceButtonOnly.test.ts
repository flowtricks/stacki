// Goal: every `{}` code button in Desktop and Studio is the shared CodeBraceButton (src/ui/CodeBraceButton.tsx), so each
// one has the Props panel's size, glyph, hit area, colours, states and tooltip. The MCP header's `{}` had grown into a
// 26px filled square beside the Props panel's quiet 18px glyph; the Fonts, Pages, data picker and Settings rows each had
// a copy of their own.
// Method: test/helpers/codeBraceScan.ts parses every .tsx file under src and studio/src and reports an icon-only
// button or button-named component holding a BracesIcon, a BracesIcon handed to a button-named component's `icon`,
// and the `{}` box's class written by hand. The only allowlisted file is the component itself. Negative space: the
// scanner runs on known-bad and known-good snippets, including a labelled button with braces beside its words (an
// action, not the `{}`), a braces icon used as a row's or a chip's mark, and the component's own file.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { scanRepository, scanText } from '../../helpers/codeBraceScan.ts';

// The runner starts every suite at the repository root.
const REPOSITORY = process.cwd();

test('no `{}` button is drawn outside CodeBraceButton in src or studio/src', () => {
  const findings = scanRepository(REPOSITORY, ['src', 'studio/src']);
  const lines = findings.map((finding) => `${finding.file}:${finding.line} ${finding.reason}`);
  assert.deepEqual(lines, [], 'draw the `{}` with <CodeBraceButton> (src/ui/CodeBraceButton.tsx)');
});

test('the scanner reports a DOM button holding only the braces', () => {
  const found = scanText('a.tsx', 'const a = <button type="button" className="x" onClick={f}>\n  <BracesIcon size={13} />\n</button>;');
  assert.equal(found.length, 1);
  assert.equal(found[0]?.reason, 'icon-only-button');
  assert.equal(found[0]?.line, 1);
});

test('the scanner reports a button-named component holding only the braces', () => {
  assert.equal(scanText('a.tsx', 'const a = <TipButton label="x"><BracesIcon size={12} /></TipButton>;').length, 1);
  assert.equal(scanText('a.tsx', 'const a = <RowAction label="x"><BracesIcon size={12} /></RowAction>;').length, 1);
});

test('the scanner reports the braces handed to an icon action', () => {
  const found = scanText('a.tsx', 'const a = <SettingsIconAction label="Open" icon={<BracesIcon size={12} />} presence="always" onClick={f} />;');
  assert.equal(found.length, 1);
  assert.equal(found[0]?.reason, 'icon-prop');
});

test('the scanner reports the `{}` box class written by hand, in a string or a template', () => {
  assert.equal(scanText('a.tsx', 'const a = <span className="prop-expr-toggle x" />;')[0]?.reason, 'box-class');
  assert.equal(scanText('a.tsx', 'const a = <button className={`prop-expr-toggle${on ? " on" : ""}`} />;')[0]?.reason, 'box-class');
  assert.equal(scanText('a.tsx', 'const a = <button className={`x ${y} prop-expr-toggle`} />;')[0]?.reason, 'box-class');
});

test('the scanner accepts a labelled action, a braces mark, other icons and a longer class name', () => {
  assert.deepEqual(scanText('a.tsx', 'const a = <button onClick={f}><BracesIcon size={12} /><span>Open astro.config</span></button>;'), []);
  assert.deepEqual(scanText('a.tsx', 'const a = <button onClick={f}><BracesIcon size={12} />{label}</button>;'), []);
  assert.deepEqual(scanText('a.tsx', 'const a = <LineageRow icon={<BracesIcon size={12} />} name="q" />;'), []);
  assert.deepEqual(scanText('a.tsx', 'const a = <span className="chip"><BracesIcon size={11} />{name}</span>;'), []);
  assert.deepEqual(scanText('a.tsx', 'const a = <button onClick={f}><CodeIcon size={13} /></button>;'), []);
  assert.deepEqual(scanText('a.tsx', 'const a = <Toggle on={x}><BracesIcon size={14} /></Toggle>;'), []);
  assert.deepEqual(scanText('a.tsx', 'const a = <span className="prop-expr-toggle-group" />;'), []);
});

test('the component file itself is the one allowed place', () => {
  const own = 'const a = <button className="prop-expr-toggle"><BracesIcon size={12} /></button>;';
  assert.deepEqual(scanText('src/ui/CodeBraceButton.tsx', own), []);
  assert.equal(scanText('src/ui/Other.tsx', own).length, 2);
});
