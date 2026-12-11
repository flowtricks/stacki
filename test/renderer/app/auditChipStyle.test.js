// Goal: pin that Settings -> Audits keeps its own section look beside the Roles tab's styles: the section heading's side
// padding matches its rows' and is set with a selector specific enough to beat roles.css (which loads later), and the one
// line above the sections (where the checks a code tool runs moved) is muted text, never a bordered notice. The placeholder phrases and token lists this file
// once pinned as tags are gone with the checks that read them (docs/lint-audits.md, "Built-in checks that moved").
// Method: read the stylesheet and assert the structure the design depends on.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { repoPath } = require('../../helpers/sources.js');

const css = fs.readFileSync(repoPath('src/features/audits/audits.css'), 'utf8');

test('the section heading pads its sides like its rows, with a selector that outranks roles.css', () => {
  assert.match(css, /\.audits-settings-section \.audits-settings-heading \{[^}]*padding: 0 8px;/);
  assert.match(css, /\.audits-settings \.audits-settings-row \{[^}]*padding: 5px 8px;/);
});

test('the line about the moved checks is muted text with no border', () => {
  const line = css.match(/\.audits-settings-moved \{[^}]*\}/);
  assert.ok(line);
  assert.match(line[0], /color: var\(--text-dim\)/);
  assert.doesNotMatch(line[0], /border/);
});
