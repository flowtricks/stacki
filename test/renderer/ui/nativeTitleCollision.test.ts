// Goal: the app never shows the browser's native tooltip. Hover text is always the app's own tip: an element carries
// `data-tooltip="…"` and src/ui/GlobalTooltip.tsx draws it after a resting pointer or on keyboard focus (AGENTS.md
// "Tooltips"). The native box is drawn by the operating system, cannot be themed, and once covered the app's own tips
// (the Audits settings rows titled every descendant, so the (i) mark showed both at once).
// Method: test/helpers/nativeTitleScan.ts parses every .ts and .tsx file under src and studio/src and reports a `title`
// attribute on a DOM element, a `<title>` element, a `.title =` assignment and a `setAttribute('title', …)` call. The allowed
// cases live in the scanner with their reasons (an iframe's accessible name, `document.title`). Negative space: the scanner
// itself is run on known-bad and known-good snippets, including `title=""` (now `data-tooltip=""`) and a component's `title`
// prop (a heading, not a native title). The runtime half, the tip components blanking an inherited tip, is held by
// tipTriggerTitle.test.js, and GlobalTooltip's own behaviour by globalTooltip.test.js.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { scanRepository, scanText } from '../../helpers/nativeTitleScan.ts';

// The runner starts every suite at the repository root.
const REPOSITORY = process.cwd();

test('no native title in src or studio/src', () => {
  const found = scanRepository(REPOSITORY, ['src', 'studio/src']);
  const lines = found.map((title) => `${title.file}:${title.line} ${title.tag} ${title.reason}`);
  assert.deepEqual(lines, [], 'use data-tooltip (GlobalTooltip) instead of title; add aria-label where the title was the only name');
});

test('the scanner reports a title attribute on a DOM element, blank or not', () => {
  const found = scanText('a.tsx', 'const a = <button title="Close">x</button>;');
  assert.equal(found.length, 1);
  assert.equal(found[0]?.tag, 'button');
  assert.equal(found[0]?.reason, 'title-attribute');
  assert.equal(found[0]?.line, 1);
  assert.equal(scanText('a.tsx', 'const a = <span title="">{name}</span>;').length, 1, 'the blank is data-tooltip="" now');
  assert.equal(scanText('a.tsx', 'const a = <input title={why} />;').length, 1, 'a self-closing element too');
});

test('the scanner reports an SVG title element', () => {
  const found = scanText('a.tsx', 'const a = <svg><title>Close</title><path d="M0 0" /></svg>;');
  assert.equal(found.length, 1);
  assert.equal(found[0]?.reason, 'title-element');
});

test('the scanner reports a title set on an element from code', () => {
  const assigned = scanText('a.ts', 'element.title = label;');
  assert.equal(assigned.length, 1);
  assert.equal(assigned[0]?.reason, 'title-property');
  assert.equal(assigned[0]?.tag, 'element');
  const set = scanText('a.ts', "node.setAttribute('title', label);");
  assert.equal(set.length, 1);
  assert.equal(set[0]?.reason, 'title-set-attribute');
});

test('the scanner reports a title in markup built in a string, and in an editor decoration’s attributes', () => {
  const chip = scanText('a.ts', 'const html = ` data-value="${value}" title="${name}"`;');
  assert.equal(chip.length, 1);
  assert.equal(chip[0]?.reason, 'title-in-markup');
  assert.equal(scanText('a.ts', `const html = '<span class="chip" title="Name">x</span>';`).length, 1);
  const decoration = scanText('a.ts', "Decoration.mark({ class: 'mark', attributes: { title: why } });");
  assert.equal(decoration.length, 1);
  assert.equal(decoration[0]?.reason, 'title-attribute');
});

test('the scanner accepts data-tooltip, a heading prop, an iframe name, document.title and reading a title', () => {
  assert.deepEqual(scanText('a.tsx', 'const a = <button data-tooltip="Close" aria-label="Close">x</button>;'), []);
  assert.deepEqual(scanText('a.tsx', 'const a = <span data-tooltip="">{name}</span>;'), []);
  assert.deepEqual(scanText('a.tsx', 'const a = <Section title="Checks"><InfoHint text="why" /></Section>;'), []);
  assert.deepEqual(scanText('a.tsx', 'const a = <iframe title="Preview" src={url} />;'), []);
  assert.deepEqual(scanText('a.ts', 'document.title = name;'), []);
  assert.deepEqual(scanText('a.ts', "const t = element.getAttribute('title') ?? entry.title;"), []);
  assert.deepEqual(scanText('a.ts', 'const page = `<head><title>${name}</title></head>`;'), [], 'a document head title in served HTML');
  assert.deepEqual(scanText('a.ts', "const entry = { title: 'Home', attributes: { id: 'x' } };"), [], 'a title beside, not inside, attributes');
});
