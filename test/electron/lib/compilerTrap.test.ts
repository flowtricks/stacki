// Goal: no failure of the Astro compiler can crash or wedge Stacki. @astrojs/compiler 4 runs a Go program in
// WebAssembly with a 2 GiB heap that a large .astro file exhausts; the failed call then leaves the runtime's timers to
// throw "Go program has already exited" after it returns. The property walks used to run it in Electron's main
// process; they now read pages through Stacki's own reader, and the one remaining use, the code intelligence process's
// TSX print, contains a trap.
// Method: three checks. (1) Every module main loads, followed through the built requires from dist/electron/main.js,
// is read for the compiler: none may load it. (2) The uncaught-error hook the code intelligence process installs is
// driven with a dead compiler's error, which it logs and survives, and with any other error, which still ends the
// process. (3) A real trap: a child Node process installs that hook, prints the TSX of a page of several megabytes
// (past the compiler's heap), waits past the runtime's leftover timers, then prints a small page. The big page comes
// back empty with a problem saying why, the small one prints, and the child exits cleanly.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { COMPILER_EXIT_MESSAGE, containCompilerExits, isCompilerExit } from '#dist/electron/lib/codeIntel/compilerTrap.js';

const MAIN = fileURLToPath(import.meta.resolve('#dist/electron/main.js'));
const ASTRO_DOCUMENT = fileURLToPath(import.meta.resolve('#dist/electron/lib/codeIntel/astroDocument.js'));
const COMPILER_TRAP = fileURLToPath(import.meta.resolve('#dist/electron/lib/codeIntel/compilerTrap.js'));
const REQUIRE = /require\("([^"]+)"\)/g;
// Bytes of the trapping page: a page this dense in nodes ran convertToTSX's heap out from about 2 MB.
const TRAP_BYTES = 3 * 1024 * 1024;
// Longer than the dead runtime's timers took to fire.
const LATE_ERROR_WAIT_MS = 1_500;

test('main never loads the Astro compiler', () => {
  const files = [MAIN];
  const seen = new Set(files);
  const packages = new Set<string>();
  for (let index = 0; index < files.length; index += 1) {
    const file = files[index];
    assert.ok(file !== undefined);
    const code = fs.readFileSync(file, 'utf8');
    for (const match of code.matchAll(REQUIRE)) {
      const specifier = match[1] ?? '';
      if (!specifier.startsWith('.')) {
        packages.add(specifier);
        continue;
      }
      const resolved = [`${path.resolve(path.dirname(file), specifier)}.js`, path.resolve(path.dirname(file), specifier, 'index.js')].find((candidate) =>
        fs.existsSync(candidate),
      );
      if (resolved !== undefined && !seen.has(resolved)) {
        seen.add(resolved);
        files.push(resolved);
      }
    }
  }
  assert.ok(files.length > 200, `the walk follows main's modules (${files.length})`);
  assert.ok(packages.has('typescript'), 'and sees the packages they load');
  assert.deepEqual(
    [...packages].filter((name) => name.startsWith('@astrojs/compiler')),
    [],
    'no module main loads requires the compiler',
  );
  assert.ok(!seen.has(ASTRO_DOCUMENT), 'the TSX print stays in the code intelligence process');
});

test('a dead compiler’s late error is logged and survived; any other still ends the process', () => {
  const listeners: ((error: unknown) => void)[] = [];
  const logged: string[] = [];
  const exits: number[] = [];
  containCompilerExits({
    onUncaughtException: (listener) => listeners.push(listener),
    log: (message) => logged.push(message),
    exit: (code) => exits.push(code),
  });
  assert.equal(listeners.length, 1, 'one hook is installed');
  const listener = listeners[0];
  assert.ok(listener !== undefined);
  listener(new Error(COMPILER_EXIT_MESSAGE));
  assert.deepEqual(exits, [], 'the process keeps running');
  assert.match(logged[0] ?? '', /ran out of memory/);
  listener(new Error('something else'));
  assert.deepEqual(exits, [1], 'anything else ends it, as Node would');
  assert.equal(isCompilerExit(new Error(COMPILER_EXIT_MESSAGE)), true);
  assert.equal(isCompilerExit(COMPILER_EXIT_MESSAGE), false, 'only an Error the runtime threw counts');
  assert.equal(isCompilerExit(new Error(`${COMPILER_EXIT_MESSAGE}!`)), false);
});

test('a real compiler trap leaves the process healthy and the next file prints', () => {
  const script = `
    const { astroDocument } = require(${JSON.stringify(ASTRO_DOCUMENT)});
    const { containCompilerExits } = require(${JSON.stringify(COMPILER_TRAP)});
    const logged = [];
    containCompilerExits({ onUncaughtException: (l) => process.on('uncaughtException', l), log: (m) => logged.push(m), exit: (c) => process.exit(c) });
    const unit = '<b a={x}>{y}</b><Card t="w" {...z} />\\n';
    const big = '---\\nconst x = 1;\\n---\\n' + unit.repeat(Math.ceil(${TRAP_BYTES} / unit.length));
    const trapped = astroDocument(big, '/big.astro');
    setTimeout(() => {
      const next = astroDocument('---\\nconst title = "x";\\n---\\n<h1>{title}</h1>\\n', '/small.astro');
      const problem = trapped.problems[0];
      console.log(JSON.stringify({ problems: trapped.problems.length, message: problem ? problem.message : '', from: problem ? problem.from : -1, next: next.code.includes('title'), nextProblems: next.problems.length }));
    }, ${LATE_ERROR_WAIT_MS});
  `;
  const child = spawnSync(process.execPath, ['-e', script], { encoding: 'utf8', timeout: 120_000 });
  assert.equal(child.status, 0, `the child exits cleanly: ${child.stderr.split('\n').slice(-5).join('\n')}`);
  const line = child.stdout.trim().split('\n').at(-1) ?? '';
  const report: unknown = JSON.parse(line);
  assert.ok(typeof report === 'object' && report !== null && !Array.isArray(report), 'the child reports an object');
  const field = (name: string): unknown => Object.getOwnPropertyDescriptor(report, name)?.value;
  assert.equal(field('problems'), 1, 'the trapped file has one problem');
  assert.match(String(field('message')), /Type information is off for this file: the Astro compiler could not read it/);
  assert.equal(field('from'), 0, 'shown on the first line');
  assert.equal(field('next'), true, 'the next file prints with a fresh compiler');
  assert.equal(field('nextProblems'), 0);
});
