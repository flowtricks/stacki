// Goal: the Windows risk scan catches each pattern that failed on GitHub after a green
// local gate, passes its near misses and the helpers that replaced it, and works as a ratchet:
// no file may gain a finding, a new file has none, and a rewrite of the baseline may only lower it.
// Methodology: each rule gets a line that must match and near misses that must not (the safe
// helper, a comment, a file the rule does not cover); the ratchet gets built counts; the real
// repository is scanned against the committed baseline, so a regression fails here as in Check.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  BASELINE_PATH,
  compareBaseline,
  countFindings,
  loweredOnly,
  parseBaseline,
  scanRepository,
  scanText,
} from '../../../scripts/release/windowsRiskScan.mts';

const rules = (file: string, line: string): readonly string[] => scanText(file, line).map((finding) => finding.rule);

test('short temp path: fs.realpathSync of the temp folder, not the native or long form', () => {
  assert.deepEqual(rules('test/a.test.ts', "const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'x-')));"), ['short-temp-path']);
  assert.deepEqual(rules('electron/a.ts', 'const base = realpathSync(tmpdir());'), ['short-temp-path']);
  assert.deepEqual(rules('test/a.test.ts', "const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'x-')));"), []);
  assert.deepEqual(rules('test/a.test.ts', "const root = longTemporaryFolder('x-');"), []);
  assert.deepEqual(rules('test/a.test.ts', 'const real = fs.realpathSync(project);'), [], 'a realpath of a project is fine');
  assert.deepEqual(rules('test/a.test.ts', '// fs.realpathSync(os.tmpdir()) keeps the short name'), [], 'a comment names the pattern');
  assert.deepEqual(rules('docs/a.md', 'fs.realpathSync(os.tmpdir())'), [], 'only source files');
});

test('import flag: a raw path after --import, not a file URL', () => {
  assert.deepEqual(rules('test/a.ts', 'NODE_OPTIONS: `--import=${preload}`,'), ['import-flag-path']);
  assert.deepEqual(rules('test/a.ts', "const flag = '--import=' + file;"), ['import-flag-path']);
  assert.deepEqual(rules('test/a.ts', 'return `--import=${url.href}`;'), []);
  assert.deepEqual(rules('test/a.ts', 'assert.equal(flag, `--import=${href}`);'), []);
  assert.deepEqual(rules('test/a.ts', 'const flag = `--import=${pathToFileURL(file).href}`;'), []);
  assert.deepEqual(rules('test/a.ts', 'NODE_OPTIONS: preloadImportFlag(preload),'), []);
});

test('capturePage: a raw capture in a test, not the retrying helper or the helper itself', () => {
  assert.deepEqual(rules('test/renderer/x.test.js', 'const image = await contents.capturePage();'), ['raw-capture-page']);
  assert.deepEqual(rules('test/renderer/x.test.js', 'const image = await capturePageRetrying(contents);'), []);
  assert.deepEqual(rules('test/helpers/capturePage.js', 'return contents.capturePage(...args);'), []);
  assert.deepEqual(rules('electron/app/screenshot.ts', 'const image = await contents.capturePage();'), [], 'app code is not a test probe');
});

test('package manager spawn: a bare npm without a shell, not the .cmd or the npm script', () => {
  assert.deepEqual(rules('scripts/a.ts', "childProcess.execFileSync('npm', ['run', 'x']);"), ['bare-package-manager-spawn']);
  assert.deepEqual(rules('test/a.test.js', "spawnSync('npx', ['astro', 'build'], { cwd });"), ['bare-package-manager-spawn']);
  assert.deepEqual(rules('scripts/a.ts', "spawnSync(process.execPath, [npmCli, 'test']);"), []);
  assert.deepEqual(rules('scripts/a.ts', "spawnSync('npm.cmd', ['test'], { shell: true });"), []);
  assert.deepEqual(rules('scripts/a.ts', "spawn('node', ['npm']);"), []);
});

test('folder removal: one without retries in a test that starts a process, not the helper or a test that starts none', () => {
  const starts = "import { spawn } from 'node:child_process';\n";
  const found = ['unretried-folder-removal'];
  assert.deepEqual(rules('test/a.test.ts', `${starts}fs.rmSync(root, { recursive: true, force: true });`), found);
  assert.deepEqual(rules('test/a.test.js', "require('child_process');\ncontext.after(() => rm(root, { force: true, recursive: true }));"), found);
  assert.deepEqual(rules('studio/test/a.test.ts', `${starts}await rm(path.join(root, 'dist'), { recursive: true });`), found);
  assert.deepEqual(rules('test/a.test.ts', `${starts}context.after(() => removeFolder(root));`), []);
  assert.deepEqual(rules('test/a.test.ts', `${starts}fs.rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });`), []);
  assert.deepEqual(rules('test/a.test.ts', `${starts}fs.rmSync(path.join(root, 'page.astro'));`), [], 'one file is not a folder');
  assert.deepEqual(rules('test/a.test.ts', `${starts}fs.mkdirSync(root, { recursive: true });`), [], 'making one is fine');
  assert.deepEqual(rules('test/a.test.ts', 'fs.rmSync(root, { recursive: true, force: true });'), [], 'no process ran in it');
  assert.deepEqual(rules('electron/a.ts', `${starts}fs.rmSync(root, { recursive: true, force: true });`), [], 'app code has its own helper');
});

test('the ratchet: more than the baseline fails, a new file fails, fewer passes and may be written', () => {
  const baseline = parseBaseline(JSON.stringify({ 'short-temp-path': { 'test/a.test.ts': 2 } }));
  const finding = { rule: 'short-temp-path', line: 1, text: 'x' };
  const two = countFindings([
    { ...finding, file: 'test/a.test.ts' },
    { ...finding, file: 'test/a.test.ts' },
  ]);
  assert.deepEqual(compareBaseline(two, baseline), { regressions: [], improvements: 0 });
  const three = countFindings([...Array.from({ length: 3 }, () => ({ ...finding, file: 'test/a.test.ts' }))]);
  assert.deepEqual(compareBaseline(three, baseline).regressions, [{ rule: 'short-temp-path', file: 'test/a.test.ts', count: 3, allowed: 2 }]);
  const elsewhere = countFindings([{ ...finding, file: 'test/new.test.ts' }]);
  assert.equal(compareBaseline(elsewhere, baseline).regressions[0]?.allowed, 0, 'a new file has no allowance');
  const one = countFindings([{ ...finding, file: 'test/a.test.ts' }]);
  assert.deepEqual(compareBaseline(one, baseline), { regressions: [], improvements: 1 });
  assert.equal(loweredOnly(one, baseline), true);
  assert.equal(loweredOnly(three, baseline), false, 'a rewrite may never raise a count');
});

test('the baseline parser refuses unknown rules and counts that are not positive whole numbers', () => {
  assert.throws(() => parseBaseline('{"no-such-rule":{}}'), /is a known rule/);
  assert.throws(() => parseBaseline('{"short-temp-path":{"a.ts":0}}'), /is positive/);
  assert.throws(() => parseBaseline('{"short-temp-path":{"a.ts":1.5}}'), /whole count/);
  assert.throws(() => parseBaseline('[]'), /is not a list/);
});

test('the repository has no finding beyond the committed baseline', () => {
  const baseline = parseBaseline(readFileSync(BASELINE_PATH, 'utf8'));
  const comparison = compareBaseline(countFindings(scanRepository(process.cwd())), baseline);
  assert.deepEqual(comparison.regressions, []);
});
