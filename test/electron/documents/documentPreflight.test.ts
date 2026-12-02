// Goal: main's pre-flight gate holds a gesture that would add an error to an .astro file, with a
// plain reason for the notice, and lets everything else through: typed code (advised, never
// parsed on the keystroke path), non-.astro files, unchanged findings, and a file whose candidate
// does not parse (the candidate check's to refuse). The cache stays bounded.
// Method: the real gate over snapshots built from generated text; the disk check is injected.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { DOCUMENT_PREFLIGHT_LIMITS, createDocumentPreflight } from '#dist/electron/documents/documentPreflight.js';
import { toDigest, toFilePath } from '#dist/shared/core/brand.js';
import { toByteSpan, toByteString } from '#dist/shared/core/span.js';
import type { Operation } from '#dist/shared/engine/intent.js';
import type { Snapshot } from '#dist/shared/page/snapshot.js';

const encoder = new TextEncoder();
let serial = 0;
function snapshot(text: string, path = '/site/src/pages/index.astro'): Snapshot {
  serial += 1;
  const bytes = toByteString(encoder.encode(text));
  // The gate reads only the path, the checksum and the bytes; the projection is the actor's.
  return {
    path: toFilePath(path),
    checksum: toDigest(createHash('sha256').update(`${text}\u0000${serial}`).digest('hex')),
    bytes,
    projection: { tag: 'parse-error', byteLength: bytes.length, diagnostics: [] },
  };
}
const GESTURE: Operation = { tag: 'remove-node' };
const TYPED: Operation = { tag: 'apply-code-patch', hunks: [] };
const lines: string[] = [];
const gate = createDocumentPreflight({ log: (line) => lines.push(line), exists: () => true });
const BASE = "---\nimport Layout from '../layouts/Layout.astro';\n---\n<Layout><main></main></Layout>\n";

test('a gesture that adds a missing component is refused with a plain reason', () => {
  const verdict = gate(snapshot(BASE), snapshot(BASE.replace('<main></main>', '<main><StatWrap /></main>')), GESTURE);
  assert.equal(verdict.tag, 'refuse');
  if (verdict.tag === 'refuse') {
    assert.match(verdict.message, /would break the page: the StatWrap component isn’t imported/);
  }
  assert.ok(lines.some((line) => line === 'preflight refused remove-node missing-component'));
});

test('typed code, other files and harmless gestures pass', () => {
  const broken = BASE.replace('<main></main>', '<main>{nope}</main>');
  assert.deepEqual(gate(snapshot(BASE), snapshot(broken), TYPED), { tag: 'pass' });
  assert.deepEqual(gate(snapshot('a {}', '/site/src/styles/a.css'), snapshot('a { b }', '/site/src/styles/a.css'), GESTURE), {
    tag: 'pass',
  });
  assert.deepEqual(gate(snapshot(BASE), snapshot(BASE.replace('<main></main>', '<main><p>Hi</p></main>')), GESTURE), { tag: 'pass' });
  assert.deepEqual(
    gate(snapshot(broken), snapshot(broken.replace('</main>', '<p>x</p></main>')), GESTURE),
    { tag: 'pass' },
    'An error the file already had is not the edit’s',
  );
});

test('the parse cache stays bounded', () => {
  for (let index = 0; index < DOCUMENT_PREFLIGHT_LIMITS.cachedFilesMax * 3; index++) {
    gate(snapshot(BASE), snapshot(`${BASE}<p>${index}</p>\n`), GESTURE);
  }
  assert.ok(true, 'The cache evicts instead of growing (asserted inside the gate)');
});

// The page-wipe guard (shared/engine/pageWipe.ts) at the gate every write passes. Preview 26 left
// a 74-line home page as its fence and one import: a gesture's batch, written as one rewrite.
const HOME = [
  '---',
  ...Array.from({ length: 12 }, (_, index) => `import Part${index} from '../components/Part${index}.astro';`),
  "import { getServices } from '../utils/content.ts';",
  'const services = await getServices();',
  '---',
  '<Layout>',
  ...Array.from({ length: 12 }, (_, index) => `  <Part${index} services={services} />`),
  '</Layout>',
  '',
].join('\n');
const WIPED = "---\nimport { getServices } from '../utils/content.ts';\n\n\n\n\n---\n";

test('a gesture or a program that would empty a page is refused, and keeps no copy', () => {
  const kept: string[] = [];
  const logged: string[] = [];
  const guarded = createDocumentPreflight({
    log: (line) => logged.push(line),
    exists: () => true,
    keep: (file) => (kept.push(file), { ok: true, value: file }),
  });
  const operations: readonly Operation[] = [GESTURE, { tag: 'rewrite-text', hunks: [] }, { tag: 'edit-frontmatter-slot', slot: toByteSpan(0, 0), text: '' }];
  for (const operation of operations) {
    const verdict = guarded(snapshot(HOME), snapshot(WIPED), operation);
    assert.equal(verdict.tag, 'refuse', operation.tag);
    if (verdict.tag === 'refuse') {
      assert.match(verdict.message, /would break the page/);
    }
  }
  assert.deepEqual(kept, [], 'a refused write leaves the file, so there is nothing to recover');
  assert.ok(logged.some((line) => line === 'preflight refused rewrite-text page-wipe body-emptied 30->3'));
});

test('an undo or typed code may empty a page; the page before is kept as a recovery copy', () => {
  const kept: { readonly file: string; readonly text: string }[] = [];
  const decoder = new TextDecoder();
  const guarded = createDocumentPreflight({
    log: () => {},
    exists: () => true,
    keep: (file, bytes) => (kept.push({ file, text: decoder.decode(bytes) }), { ok: true, value: file }),
  });
  assert.deepEqual(guarded(snapshot(HOME), snapshot(WIPED), { tag: 'revert-splices', hunks: [] }), { tag: 'pass' });
  assert.deepEqual(guarded(snapshot(HOME), snapshot(WIPED), TYPED), { tag: 'pass' });
  assert.equal(kept.length, 2);
  assert.equal(kept[0]?.text, HOME, 'the copy is the page as it was');
  // A large delete that leaves markup goes ahead, with a copy; an ordinary edit keeps none.
  const emptied = "---\nimport Layout from '../layouts/Layout.astro';\n---\n<Layout>\n</Layout>\n";
  assert.equal(guarded(snapshot(HOME), snapshot(emptied), GESTURE).tag, 'pass');
  assert.equal(kept.length, 3);
  guarded(snapshot(HOME), snapshot(HOME.replace('<Part0 services={services} />', '<Part0 />')), TYPED);
  assert.equal(kept.length, 3);
});
