// Goal: a Studio release that installed Desktop and Studio clients cannot download never ships
// again, and the move to the larger limits clients accept from 1.4.24 happens on a stated day,
// not by accident. 1.4.18's release file was 32,255,496 bytes; every client up to 1.4.17 refuses more than
// 32,000,000 (RELEASE_BYTES_MAX), and the content-only count in parseRelease (31.3 MB) passed
// because JSON escaping adds about 3%, so `astro-studio update` and Desktop setup both failed.
// Method: build the release in memory from the assembled tree, exactly as `release:bundle` does,
// and hold its serialized bytes under RELEASE_SERIALIZED_BYTES_TARGET, and its file count fifty files, under the fixed
// limits installed clients enforce (32,000,000 bytes, 3,000 files); then check that stripping
// vendored comments keeps directives, keeps the code identical, and refuses what it must not touch.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { buildRelease, RELEASE_FILES_TARGET, RELEASE_SERIALIZED_BYTES_TARGET, serializeRelease } from '../scripts/releaseBundle';
import { stripReleaseComments } from '../scripts/releaseComments';
import { LEGACY_CLIENTS, parseRelease, RELEASE_BYTES_MAX, RELEASE_FILES_MAX } from '../src/features/updates/release';

const studio = fileURLToPath(new URL('../', import.meta.url));

test('the release file stays under its target, below what installed clients accept', async () => {
  const release = await buildRelease(studio);
  const text = serializeRelease(release);
  const bytes = Buffer.byteLength(text, 'utf8');
  assert.equal(LEGACY_CLIENTS.releaseBytesMax, 32_000_000, 'Clients up to 1.4.23 hold this bound; raising it here does not reach them');
  assert.ok(
    bytes <= RELEASE_SERIALIZED_BYTES_TARGET,
    `Studio release is ${bytes} bytes, over the ${RELEASE_SERIALIZED_BYTES_TARGET} target (clients up to 1.4.23 refuse ${LEGACY_CLIENTS.releaseBytesMax})`,
  );
  assert.equal(LEGACY_CLIENTS.releaseFilesMax, 3000, 'Clients up to 1.4.23 hold this bound; raising it here does not reach them');
  assert.ok(
    release.files.length <= RELEASE_FILES_TARGET,
    `Studio release has ${release.files.length} files, over the ${RELEASE_FILES_TARGET} target (clients up to 1.4.23 refuse ${LEGACY_CLIENTS.releaseFilesMax}); ` +
      'drop vendored files Studio does not import from scripts/shared-source.json',
  );
  // The parser an installed client runs reads the written file back unchanged.
  const parsed = parseRelease(JSON.parse(text));
  assert.equal(parsed.files.length, release.files.length);
  assert.equal(parsed.version, release.version);
  // Studio's own sources keep their comments; only the generated vendor tree loses them.
  const own = release.files.find((file) => file.path === 'scripts/assemble.ts');
  assert.ok(own?.content.includes('// A project release contains this generated tree.'));
  // Repository-only files stay out: the release tooling itself is one of them.
  assert.equal(
    release.files.some((file) => file.path === 'scripts/releaseComments.ts'),
    false,
  );
});

test("the serialized size, not the content size, is held to the old clients' limit", () => {
  const content = '"\n'.repeat(Math.ceil(LEGACY_CLIENTS.releaseBytesMax / 4) + 1);
  const release = { format: 1, version: '1.0.0', files: [{ path: 'README.md', content }] } as const;
  assert.ok(Buffer.byteLength(content) < LEGACY_CLIENTS.releaseBytesMax, 'The content alone fits');
  assert.throws(() => serializeRelease(release), /up to 1\.4\.23 refuse more than 32000000/);
});

// The transition, held both ways: a client from 1.4.24 accepts more than the old ones, still
// within a bound, and every release keeps to the old limits. Using the room is a deliberate change
// to the targets, made on or after LEGACY_CLIENTS.untilDay, never a side effect of growth.
test('new clients accept more, within a bound, and releases keep to the old limits until the stated day', () => {
  assert.ok(RELEASE_BYTES_MAX > LEGACY_CLIENTS.releaseBytesMax, 'clients from 1.4.24 accept more bytes');
  assert.ok(RELEASE_BYTES_MAX <= 64_000_000, 'the download stays bounded');
  assert.ok(RELEASE_FILES_MAX > LEGACY_CLIENTS.releaseFilesMax, 'clients from 1.4.24 accept more files');
  assert.ok(RELEASE_FILES_MAX <= 10_000, 'the file count stays bounded');
  assert.ok(RELEASE_SERIALIZED_BYTES_TARGET < LEGACY_CLIENTS.releaseBytesMax);
  assert.ok(RELEASE_FILES_TARGET < LEGACY_CLIENTS.releaseFilesMax);
  assert.match(LEGACY_CLIENTS.untilDay, /^\d{4}-\d{2}-\d{2}$/);
});

test('parseRelease still refuses a release over the bound this client accepts', () => {
  const files = Array.from({ length: RELEASE_FILES_MAX + 1 }, (_, index) => ({ path: `docs/f${index}.md`, content: '' }));
  assert.throws(() => parseRelease({ format: 1, version: '1.0.0', files }), /Unsupported Studio release/);
});

test('vendored comments go, directives and code stay', () => {
  const source = [
    '// A prose comment on its own line.',
    "import { a } from './a'; // Why a.",
    '/** Documentation. */',
    'export function f(): number {',
    '  // @ts-expect-error The test needs the wrong type.',
    "  const x: number = 'y';",
    '  /* eslint-disable-next-line no-console */',
    '  const pattern = /\\/\\/ not a comment/;',
    '  const template = `// also not a comment ${a}`;',
    '  return /*#__PURE__*/ x + pattern.source.length + template.length;',
    '}',
    '',
  ].join('\n');
  const stripped = stripReleaseComments('vendor/stacki/shared/example.ts', source);
  assert.doesNotMatch(stripped, /prose comment|Why a|Documentation/);
  assert.match(stripped, /@ts-expect-error/);
  assert.match(stripped, /eslint-disable-next-line/);
  assert.match(stripped, /#__PURE__/);
  assert.match(stripped, /\/\\\/\\\/ not a comment\//);
  assert.match(stripped, /`\/\/ also not a comment \$\{a\}`/);
  assert.match(stripped, /^import \{ a \} from '\.\/a';\n/);
});

test('JSX text that looks like a comment is kept', () => {
  const source = 'export const view = <p>// shown {/* hidden */} text</p>;\n';
  const stripped = stripReleaseComments('vendor/stacki/src/view.tsx', source);
  assert.match(stripped, /<p>\/\/ shown \{\} text<\/p>/);
});

test('only vendored TypeScript sources are stripped', () => {
  assert.throws(
    () => stripReleaseComments('src/app/main.tsx', '// Kept.\n'),
    /Assertion failed: Only vendored TypeScript sources lose comments: src\/app\/main\.tsx/,
  );
  assert.throws(() => stripReleaseComments('vendor/stacki/src/types.d.ts', '/// <reference types="vite/client" />\n'), /Assertion failed/);
  assert.throws(() => stripReleaseComments('vendor/stacki/electron/content/workers/introspect.mjs', '// Kept.\n'), /Assertion failed/);
});
