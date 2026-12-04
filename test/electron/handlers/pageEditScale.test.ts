// Goal: what one canvas edit costs the main process on a large Lumos page stays far inside what a slower
// laptop can afford, and the answer is the whole page. A prop change, a delete or a duplicate is one
// `page:edit`: main plans the splice, writes it, tells the dev server, then parses the page it wrote for
// the reply. Every millisecond of it is on the way to the canvas (docs/perf/edit-latency.md), and the
// parse scales with the page. A regression that made either step grow (a reprint instead of a splice, a
// second parse, a quadratic walk) shows here as a budget broken by an order of magnitude, not as noise.
//
// Method: the Lumos fixture's every-component page, repeated COPIES times (about 85 KB, 2,000 source
// elements), is written to a temporary project (never committed, removed afterwards), and the real
// main-process handlers run through the windowless harness. Each sample reads the page, then sends one
// code patch through `page:edit` that flips the first Heading's `variant` (as a prop dropdown does), timed
// whole; the reply's parse is timed alone through `page:parse`. Warm-ups first, then SAMPLES samples; the
// p50 of each must stay under its budget. The budgets are generous on purpose (far more than a fast
// Mac measures, so a loaded CI runner passes): they catch a change in kind, not a slow day. The reply must
// hold every node of the page (rule 11: nothing is cut for being big). The numbers print as `SCALE` lines.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { mainHarness } from '../../helpers/mainHarness.ts';
import { fileURLToPath } from 'node:url';
import { toArray, toRecord } from '#dist/shared/core/record.js';

const COPIES = 3;
const WARM_UPS = 2;
const SAMPLES = 8;
// A fast Mac measures about 17 ms for the edit and 5 ms for the parse on this page.
const EDIT_MS_MEDIAN_MAX = 1_500;
const PARSE_MS_MEDIAN_MAX = 1_000;
const EXAMPLE_PAGE = fileURLToPath(new URL('../../../studio/test/fixtures/site/src/pages/example-components.astro', import.meta.url));

// The every-component page with its body repeated, ids kept unique.
function largeLumosPage(): string {
  const example = fs.readFileSync(EXAMPLE_PAGE, 'utf8');
  const fenceEnd = example.indexOf('\n---', 4);
  const open = example.indexOf('>', example.indexOf('<Layout')) + 1;
  const close = example.lastIndexOf('</Layout>');
  assert.ok(fenceEnd > 0 && open > 0 && close > open, 'the fixture page has a frontmatter and a Layout');
  const body = example.slice(open, close);
  const copies: string[] = [];
  for (let copy = 0; copy < COPIES; copy += 1) {
    copies.push(body.replace(/\bid="([^"]+)"/g, `id="$1-${copy}"`));
  }
  return `${example.slice(0, fenceEnd + 4)}\n<Layout title="Scale" theme="dark">${copies.join('')}</Layout>\n`;
}

function median(values: readonly number[]): number {
  const sorted = [...values].sort((left, right) => left - right);
  const middle = sorted[Math.floor(sorted.length / 2)];
  assert.ok(middle !== undefined, 'a median of no samples');
  return middle;
}

// A record or a list the reply must have: its absence is a broken reply, so it fails the test.
function recordOf(input: unknown, what: string): Record<string, unknown> {
  const record = toRecord(input);
  assert.ok(record !== undefined, `${what} is a record`);
  return record;
}

function listOf(input: unknown, what: string): readonly unknown[] {
  const list = toArray(input);
  assert.ok(list !== undefined, `${what} is a list`);
  return list;
}

function countNodes(nodes: readonly unknown[]): number {
  let count = 0;
  const pending = [...nodes];
  for (let visited = 0; pending.length > 0; visited += 1) {
    assert.ok(visited < 1_000_000, 'the walk is bounded');
    const node = recordOf(pending.pop(), 'a node');
    count += 1;
    pending.push(...listOf(node['children'] ?? [], 'its children'));
  }
  return count;
}

test('a canvas edit on a large Lumos page costs main a bounded, page-sized amount', async () => {
  const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-page-edit-scale-')));
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-page-edit-scale-user-'));
  const harness = mainHarness(userData);
  try {
    fs.mkdirSync(path.join(root, 'src', 'pages'), { recursive: true });
    const pagePath = path.join(root, 'src', 'pages', 'index.astro');
    fs.writeFileSync(pagePath, largeLumosPage());
    const codePatch = await import('#dist/shared/engine/codePatch.js');
    const edits: number[] = [];
    const parses: number[] = [];
    let nodes = 0;
    for (let index = 0; index < WARM_UPS + SAMPLES; index += 1) {
      const read = recordOf(await harness.invoke('page:read', pagePath), 'page:read');
      const source = String(read['source']);
      const [from, to] = source.includes('variant="h3" maxWidth={17}')
        ? ['variant="h3" maxWidth={17}', 'variant="h4" maxWidth={17}']
        : ['variant="h4" maxWidth={17}', 'variant="h3" maxWidth={17}'];
      const next = source.replace(from, to);
      assert.notEqual(next, source, 'the sample changes the page');
      const hunks = codePatch.diffCodePatch(source, next);
      assert.ok(hunks.ok, 'the patch is within bounds');
      const started = performance.now();
      const reply = recordOf(
        await harness.invoke('page:edit', { pagePath, authoredChecksum: read['checksum'], edit: { tag: 'code-patch', hunks: hunks.value } }),
        'page:edit',
      );
      const editedMs = performance.now() - started;
      assert.equal(reply['ok'], true, `page:edit applied: ${JSON.stringify(reply['error'] ?? '')}`);
      assert.equal(fs.readFileSync(pagePath, 'utf8'), next, 'the file on disk is the page the reply describes');
      const parseStarted = performance.now();
      const parsed = recordOf(await harness.invoke('page:parse', { pagePath, source: next }), 'page:parse');
      const parsedMs = performance.now() - parseStarted;
      nodes = countNodes(listOf(recordOf(reply['model'], 'the reply model')['nodes'], 'its nodes'));
      assert.equal(nodes, countNodes(listOf(recordOf(parsed['model'], 'the parse model')['nodes'], 'its nodes')), 'the reply holds the whole page');
      if (index >= WARM_UPS) {
        edits.push(editedMs);
        parses.push(parsedMs);
      }
    }
    const bytes = fs.statSync(pagePath).size;
    console.log(
      `SCALE page:edit large Lumos page ${bytes} bytes, ${nodes} nodes: edit p50 ${median(edits).toFixed(1)} ms, reply parse p50 ${median(parses).toFixed(1)} ms`,
    );
    assert.ok(nodes > 1_500, `the page is large (${nodes} nodes)`);
    assert.ok(median(edits) < EDIT_MS_MEDIAN_MAX, `page:edit p50 ${median(edits).toFixed(1)} ms is under ${EDIT_MS_MEDIAN_MAX} ms`);
    assert.ok(median(parses) < PARSE_MS_MEDIAN_MAX, `the reply's parse p50 ${median(parses).toFixed(1)} ms is under ${PARSE_MS_MEDIAN_MAX} ms`);
  } finally {
    harness.dispose();
    fs.rmSync(root, { recursive: true, force: true });
    fs.rmSync(userData, { recursive: true, force: true });
  }
});
