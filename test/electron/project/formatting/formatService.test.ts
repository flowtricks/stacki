// Goal: formatting runs the project's OWN installed formatter with its own config, and every way it can go wrong is a
// value, never a throw: not installed, no formatter, an unsupported file type, a formatter that crashes (its message
// shown without the project's absolute path), one that hangs past the time bound, one that floods stdout, one that
// answers bytes that are not UTF-8 text or answers nothing, text past the input bound, a bin entry that points outside
// its package, and a third run at once. The real Prettier formats a temporary copy project with its own .prettierrc.
// Method: temporary fixture projects only (never a real site). Stand-in formatters are tiny Node scripts installed as
// node_modules/prettier with their own package.json `bin`; bounds are shortened through spawnFormatter's bounds
// parameter so the timeout and output cases finish quickly. The real-Prettier case links this repository's own
// installed prettier into the fixture's node_modules, as a project's install would put it there.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { binEntry, parsedOutput, runFormatter, spawnFormatter } from '#dist/electron/project/formatting/formatRunner.js';
import { codeFormatReplyOf, formatInfoOf, formatTextIn, routeCodeFormat } from '#dist/electron/project/formatting/formatService.js';
import { FORMATTERS } from '#dist/shared/properties/formatting/formatterRegistry.js';
import { FORMAT_LIMITS, runBoundsFor } from '#dist/shared/ipc/formatting.js';

// Tests run from the repository root (the gate's working directory).
const REPOSITORY = process.cwd();
const host = { nodeBin: () => process.execPath };
const prettierRunner = FORMATTERS.prettier.runners[0];
assert.ok(prettierRunner !== undefined, 'Prettier has a runner');

function project(files: Readonly<Record<string, string>>): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'stacki-format-'));
  for (const [name, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, name)), { recursive: true });
    fs.writeFileSync(path.join(root, name), text);
  }
  return root;
}

// A stand-in "prettier" whose bin runs `script` with the text on stdin.
function standIn(script: string): string {
  return project({
    'package.json': JSON.stringify({ devDependencies: { prettier: '3' } }),
    '.prettierrc': '{}',
    'node_modules/prettier/package.json': JSON.stringify({ name: 'prettier', version: '9.9.9', bin: { prettier: 'cli.cjs' } }),
    'node_modules/prettier/cli.cjs': script,
  });
}

const UPPER = "let s='';process.stdin.on('data',(c)=>s+=c);process.stdin.on('end',()=>process.stdout.write(s.toUpperCase()));";

test('the stand-in runs from the project with the file named on stdin and its answer returned', async () => {
  const root = standIn(UPPER);
  assert.deepEqual(await formatTextIn(root, 'src/a.css', '.a{color:red}', host), { ok: true, value: { text: '.A{COLOR:RED}' } });
  const info = formatInfoOf(root);
  assert.deepEqual(info.resolved, { kind: 'formatter', id: 'prettier', packageName: 'prettier', version: '9.9.9' });
  assert.deepEqual(info.installed, ['prettier']);
  assert.ok(info.extensions.includes('.css'));
  assert.ok(!info.extensions.includes('.astro'), 'no plugin, no Astro');
});

test('unsupported type, no formatter, not installed', async () => {
  const root = standIn(UPPER);
  assert.deepEqual(await formatTextIn(root, 'src/pages/index.astro', '---\n---', host), { ok: false, error: { code: 'unsupported' } });
  assert.deepEqual(await formatTextIn(root, 'Makefile', 'all:', host), { ok: false, error: { code: 'unsupported' } });
  const empty = project({ 'package.json': '{}' });
  assert.deepEqual(await formatTextIn(empty, 'a.css', 'a{}', host), { ok: false, error: { code: 'no-formatter' } });
  const chosen = project({ 'package.json': '{}', '.stacki/formatting.json': '{ "version": 1, "formatter": "biome" }' });
  assert.deepEqual(await formatTextIn(chosen, 'a.css', 'a{}', host), { ok: false, error: { code: 'not-installed' } });
  const off = project({ 'package.json': '{}', '.stacki/formatting.json': '{ "version": 1, "formatter": "none" }' });
  assert.deepEqual(await formatTextIn(off, 'a.css', 'a{}', host), { ok: false, error: { code: 'no-formatter' } });
  // An unreadable setting is the default, and said so.
  const unreadable = project({ 'package.json': '{}', '.stacki/formatting.json': '{ nope' });
  assert.equal(formatInfoOf(unreadable).settingReadable, false);
});

test('a crash is `failed` with the first line of its message, paths made relative', async () => {
  const root = standIn("process.stderr.write('\\n[error] ' + process.cwd() + '/src/a.css: SyntaxError: Unexpected }\\n  at x\\n');process.exit(2);");
  const reply = await formatTextIn(root, 'src/a.css', 'a{', host);
  assert.equal(reply.ok, false);
  assert.equal(!reply.ok && reply.error.code, 'failed');
  const detail = !reply.ok ? (reply.error.detail ?? '') : '';
  assert.ok(detail.includes('src/a.css: SyntaxError'), detail);
  assert.ok(!detail.includes(fs.realpathSync(root)) && !detail.includes(root), 'no absolute path');
});

// Windows formatters write the project root followed by `\` or `/`, and may spell the root with forward slashes; each
// spelling is written here on every system, so the case that only Windows produces is held on every runner.
test('a crash naming the root with either separator, in either spelling, is made relative', async () => {
  const spellings = ["process.cwd() + '\\\\src\\\\a.css'", "process.cwd() + '/src/a.css'", "process.cwd().split(require('path').sep).join('/') + '/src/a.css'"];
  for (const spelling of spellings) {
    const root = standIn(`process.stderr.write('[error] ' + ${spelling} + ': SyntaxError: Unexpected }\\n');process.exit(2);`);
    const reply = await formatTextIn(root, 'src/a.css', 'a{', host);
    const detail = !reply.ok ? (reply.error.detail ?? '') : '';
    assert.match(detail, /^\[error\] src[\\/]a\.css: SyntaxError/, spelling);
    assert.ok(!detail.includes(fs.realpathSync.native(root)), `no real path: ${detail}`);
    assert.ok(!detail.includes(root.split(path.sep).join('/')), `no forward-slash root: ${detail}`);
  }
});

test('time and output bounds stop the process', async () => {
  const root = project({});
  const hang = await spawnFormatter(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { root, text: '' }, { timeoutMs: 300, outputBytesMax: 1024 });
  assert.deepEqual(hang, { ok: false, error: { code: 'timeout' } });
  const flood = await spawnFormatter(
    process.execPath,
    ['-e', "process.stdout.write('x'.repeat(100000))"],
    { root, text: '' },
    { timeoutMs: 5000, outputBytesMax: 1024 },
  );
  assert.deepEqual(flood, { ok: false, error: { code: 'output-too-large' } });
  // A large file is never refused for its size (rule 11): a 6 MB text goes through, and its bounds grew with it.
  const big = standIn('process.stdin.pipe(process.stdout);');
  const text = 'a{}\n'.repeat(1_500_000);
  assert.deepEqual(await runFormatter({ root: big, runner: prettierRunner, arguments: [], text }, host), { ok: true, value: { text } });
  assert.ok(runBoundsFor(text.length).timeoutMs > FORMAT_LIMITS.timeoutMs);
  assert.ok(runBoundsFor(text.length).outputBytesMax >= text.length * 4);
});

test('output that is not text, or nothing for something, is refused', () => {
  assert.deepEqual(parsedOutput(Buffer.from([0xff, 0xfe, 0x00]), 'a'), { ok: false, error: { code: 'output-invalid' } });
  assert.deepEqual(parsedOutput(Buffer.from('a\0b'), 'a'), { ok: false, error: { code: 'output-invalid' } });
  assert.deepEqual(parsedOutput(Buffer.from(''), 'a{}'), { ok: false, error: { code: 'output-invalid' } });
  assert.deepEqual(parsedOutput(Buffer.from('\n'), '  '), { ok: true, value: { text: '\n' } });
});

test('a bin outside its package and a missing Node are refused before anything runs', async () => {
  const escape = project({ 'node_modules/prettier/package.json': JSON.stringify({ bin: '../../evil.js' }), 'evil.js': '' });
  assert.equal(binEntry(escape, prettierRunner), undefined);
  const root = standIn(UPPER);
  assert.deepEqual(await formatTextIn(root, 'a.css', 'a{}', { nodeBin: () => undefined }), { ok: false, error: { code: 'node-missing' } });
});

test('at most two runs at once per project; a third is busy', async () => {
  const root = standIn("setTimeout(() => process.stdout.write('ok'), 400);process.stdin.resume();");
  const runs = await Promise.all([1, 2, 3].map(() => formatTextIn(root, 'a.css', 'a{}', host)));
  assert.equal(runs.filter((reply) => reply.ok).length, 2);
  assert.deepEqual(runs[2], { ok: false, error: { code: 'busy' } });
});

test('the real Prettier formats a copy project with that project’s own config', async () => {
  const root = project({ 'package.json': JSON.stringify({ devDependencies: { prettier: '3' } }), '.prettierrc': '{ "useTabs": true, "singleQuote": true }' });
  fs.mkdirSync(path.join(root, 'node_modules'));
  fs.symlinkSync(path.join(REPOSITORY, 'node_modules', 'prettier'), path.join(root, 'node_modules', 'prettier'), 'junction');
  const reply = await formatTextIn(root, 'src/a.ts', 'const a = {b: "c"}\n', host);
  assert.deepEqual(reply, { ok: true, value: { text: "const a = { b: 'c' };\n" } });
  assert.deepEqual(formatInfoOf(root).style, { useTabs: true, tabWidth: 2, printWidth: 80 });
});

test('code:format routes by the project choice: Prettier to its process, Biome and Vite+ to their command, the rest answered', () => {
  const prettier = standIn(UPPER);
  assert.deepEqual(routeCodeFormat(prettier, 'src/a.css'), { kind: 'prettier' });
  assert.deepEqual(routeCodeFormat(prettier, 'src/pages/index.astro'), { kind: 'reply', reply: { kind: 'needs-astro-plugin' } });
  const off = project({ 'package.json': '{}', '.stacki/formatting.json': '{ "version": 1, "formatter": "none" }' });
  assert.deepEqual(routeCodeFormat(off, 'a.css'), { kind: 'reply', reply: { kind: 'off' } });
  const biomeMissing = project({ 'package.json': '{}', 'biome.json': '{}' });
  assert.deepEqual(routeCodeFormat(biomeMissing, 'a.css'), { kind: 'reply', reply: { kind: 'not-installed', formatter: 'Biome' } });
  const dprint = project({ 'package.json': '{}', 'dprint.json': '{}' });
  assert.deepEqual(routeCodeFormat(dprint, 'a.css'), { kind: 'reply', reply: { kind: 'other-formatter', formatter: 'dprint' } });
  assert.deepEqual(routeCodeFormat(project({ 'package.json': '{}' }), 'a.css'), { kind: 'reply', reply: { kind: 'no-prettier' } });
  const biome = project({ 'package.json': '{}', 'biome.json': '{}', 'node_modules/@biomejs/biome/package.json': '{ "version": "2.6.10" }' });
  assert.deepEqual(routeCodeFormat(biome, 'a.css'), { kind: 'cli' });
});

test('a command-line answer reads as code:format says it', () => {
  assert.deepEqual(codeFormatReplyOf({ ok: true, value: { text: 'a\n' } }, 'a\n'), { kind: 'unchanged' });
  assert.deepEqual(codeFormatReplyOf({ ok: true, value: { text: 'b\n' } }, 'a\n'), { kind: 'formatted', text: 'b\n' });
  assert.deepEqual(codeFormatReplyOf({ ok: false, error: { code: 'unsupported' } }, ''), { kind: 'unsupported' });
  assert.deepEqual(codeFormatReplyOf({ ok: false, error: { code: 'failed', detail: 'x.css: bad' } }, ''), { kind: 'failed', message: 'x.css: bad' });
  assert.deepEqual(codeFormatReplyOf({ ok: false, error: { code: 'timeout' } }, ''), {
    kind: 'failed',
    message: 'The formatter took longer than 10 seconds and was stopped.',
  });
});
