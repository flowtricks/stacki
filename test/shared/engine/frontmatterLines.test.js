// Goal: a Variables row's "Edit in code" opens the Frontmatter window on the lines that hold the variable, so the
// lines frontmatterLines (shared/engine/frontmatterManager/frontmatterLines.ts) gives must be the window's own: the
// frontmatter code as writeFrontmatter writes it, line 1 being the page's line after the opening fence.
// Method: real pages go through main's real parser with source ranges and readInventory, as the panel reads them; for
// each variable the window text (writeFrontmatter of the parsed model) is cut at the returned lines and must hold the
// declaration with its comment. Then the negative space: no frontmatter, a statement outside it, and CRLF pages.

const assert = require('node:assert/strict');
const { test } = require('node:test');
const load = require('../../helpers/rendererModule');
const { parsePage } = require('#dist/electron/parse/astroParser.js');

const { readInventory } = load('shared/engine/frontmatterManager/readInventory.ts');
const { frontmatterLines } = load('shared/engine/frontmatterManager/frontmatterLines.ts');
const { writeFrontmatter } = load('shared/page/frontmatterSource.ts');

const fileOf = (source) => {
  const parsed = parsePage(source, { locs: true });
  assert.equal(parsed.editable, true, parsed.reason);
  return { source, model: parsed.model };
};

const PAGE = `---
import Layout from "@/layouts/Layout.astro";
import { getServices } from "@/utils/content.ts";

// The services, newest first.
const services = await getServices();

const species = [
  "Dogs",
  "Cats",
];
let count = 1, other = 2;
---
<Layout>{services.length}{species}{count}{other}</Layout>
`;

function windowLinesOf(source, name) {
  const file = fileOf(source);
  const inventory = readInventory(file);
  const variable = inventory.variables.find((candidate) => candidate.name === name);
  assert.ok(variable !== undefined, `${name} is listed`);
  const lines = frontmatterLines(source, inventory.frontmatter, variable.statement);
  assert.ok(lines !== undefined, `${name} has window lines`);
  const shown = writeFrontmatter(file.model).split('\n');
  return shown.slice(lines.line - 1, lines.lineLast).join('\n');
}

test('each variable maps to the window lines that hold it, its comment included', () => {
  assert.equal(windowLinesOf(PAGE, 'services'), '// The services, newest first.\nconst services = await getServices();');
  assert.equal(windowLinesOf(PAGE, 'species'), 'const species = [\n  "Dogs",\n  "Cats",\n];');
  assert.equal(windowLinesOf(PAGE, 'other'), 'let count = 1, other = 2;');
});

test('CRLF pages map the same way', () => {
  const crlf = PAGE.replace(/\n/g, '\r\n');
  assert.equal(windowLinesOf(crlf, 'services').replace(/\r/g, ''), '// The services, newest first.\nconst services = await getServices();');
});

test('no frontmatter, or a statement outside it, answers undefined', () => {
  assert.equal(frontmatterLines('<p>Hi</p>', undefined, { from: 0, to: 2 }), undefined);
  assert.equal(frontmatterLines(PAGE, { from: 3, to: 40 }, { from: 50, to: 60 }), undefined);
  assert.equal(frontmatterLines(PAGE, { from: 3, to: 40 }, { from: 0, to: 10 }), undefined);
  // The opening fence's own line is not a window line.
  assert.equal(frontmatterLines(PAGE, { from: 3, to: 40 }, { from: 3, to: 3 }), undefined);
});
