// Goal: no card, dialog or empty state draws a decorative stack of grey skeleton bars (owner rule, 2026-12-03: the
// Sitemap's "Building your sitemap" card held one, and it is never to be used again). Skeleton shapes stay where they
// stand in for a list's own rows while it loads; inside an empty state's card they say nothing, so a busy card keeps
// its words and its busy button instead.
// Method: a source scan. Every .tsx under src/ and studio/src/ is read; each `<EmptyState` element is cut out from its
// opening line to the line, at the same indent, that closes it, and must not mention Skeleton. The old marker of the
// decorative stack (`data-seo-skeleton-rows`) must not appear anywhere. The scan is checked against a known-bad
// sample so a broken cut cannot pass by finding nothing.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const { repoPath } = require('../../helpers/sources.js');

const ROOTS = [repoPath('src'), repoPath('studio/src')];
const FILES_MAX = 20_000;

function sourceFiles() {
  const found = [];
  const stack = ROOTS.filter((root) => fs.existsSync(root));
  while (stack.length > 0) {
    assert.ok(found.length < FILES_MAX, 'the scan stays within its file bound');
    const directory = stack.pop();
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      const full = path.join(directory, entry.name);
      if (entry.isDirectory()) {
        if (entry.name !== 'node_modules') {
          stack.push(full);
        }
      } else if (entry.name.endsWith('.tsx')) {
        found.push(full);
      }
    }
  }
  return found;
}

/** Each `<EmptyState` element's source, from its opening line to the line at the same indent that closes it. */
function emptyStates(text) {
  const lines = text.split('\n');
  const elements = [];
  lines.forEach((line, index) => {
    const at = line.indexOf('<EmptyState');
    if (at < 0) {
      return;
    }
    if (/<EmptyState\b[^>]*\/>/.test(line)) {
      elements.push(line);
      return;
    }
    const indent = line.length - line.trimStart().length;
    for (let end = index + 1; end < lines.length; end += 1) {
      const next = lines[end];
      const nextIndent = next.length - next.trimStart().length;
      if (nextIndent === indent && /^\s*(\/>|<\/EmptyState>)/.test(next)) {
        elements.push(lines.slice(index, end + 1).join('\n'));
        return;
      }
    }
    elements.push(lines.slice(index).join('\n'));
  });
  return elements;
}

test('the scan finds a skeleton inside an empty state when one is there', () => {
  const bad = ['      <EmptyState', '        title="Building"', '        action={<SkeletonRows count={4} />}', '      />', ''].join('\n');
  const good = ['      <EmptyState title="Built" action={<button />} />', ''].join('\n');
  assert.equal(emptyStates(bad).filter((element) => element.includes('Skeleton')).length, 1);
  assert.equal(emptyStates(good).filter((element) => element.includes('Skeleton')).length, 0);
});

test('no empty state draws skeleton bars, and the decorative stack is gone', () => {
  const offenders = [];
  let states = 0;
  for (const file of sourceFiles()) {
    const text = fs.readFileSync(file, 'utf8');
    if (text.includes('data-seo-skeleton-rows')) {
      offenders.push(`${path.relative(repoPath('.'), file)}: data-seo-skeleton-rows`);
    }
    for (const element of emptyStates(text)) {
      states += 1;
      if (element.includes('Skeleton')) {
        offenders.push(`${path.relative(repoPath('.'), file)}: ${element.split('\n')[0].trim()}`);
      }
    }
  }
  assert.ok(states > 0, 'the scan read the empty states');
  assert.deepEqual(offenders, []);
});
