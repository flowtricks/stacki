// Goal: "Run when the site builds" decides each tool's state and its package.json edits as docs/lint-audits.md says:
// the project's own package manager names the scripts (`npm run`, `pnpm run`, `yarn`, `bun run`); a script that already
// runs the tool alone is reused, a new one takes the conventional name that is free, and nothing is overwritten; `build`
// becomes an explicit chain (ESLint, then Stylelint, then the build as it was), never `prebuild`; a missing or complex
// `build` is manual, with the exact lines; turning off restores `build` byte for byte and removes only scripts Stacki
// recorded, keeping (and reporting) one changed since or still used; Lighthouse CI only ever gets a script of its own.
// Methodology: the pure planner (shared/properties/lintAudits/lintBuildGate.ts) over hand-made scripts maps; edits are
// applied to the map the way package.json would hold them, so on → off round trips can be checked exactly.
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildGates,
  buildGateRecordText,
  chainOf,
  parseBuildGateRecord,
  planBuildGate,
  type BuildGateInput,
  type BuildGateEdits,
} from '#dist/shared/properties/lintAudits/lintBuildGate.js';

const READY = { eslint: 'configured', stylelint: 'configured', lighthouse: 'needs-chrome' } as const;

interface InputOptions {
  readonly manager?: BuildGateInput['manager'];
  readonly record?: BuildGateInput['record'];
  readonly setup?: BuildGateInput['setup'];
}

function input(scripts: Readonly<Record<string, string>> | undefined, options: InputOptions = {}): BuildGateInput {
  return {
    scripts: scripts === undefined ? undefined : new Map(Object.entries(scripts)),
    manager: options.manager ?? 'npm',
    record: options.record ?? new Map(),
    setup: options.setup ?? READY,
  };
}

/** The scripts after a plan's edits, in package.json's order (a new script goes last, as the JSON editor puts it). */
function applied(before: BuildGateInput, edits: BuildGateEdits): BuildGateInput {
  assert.ok(before.scripts !== undefined);
  const scripts = new Map(before.scripts);
  for (const edit of edits.scripts) {
    if ('remove' in edit) {
      scripts.delete(edit.name);
    } else {
      scripts.set(edit.name, edit.command);
    }
  }
  return { ...before, scripts, record: edits.record };
}

function plan(from: BuildGateInput, tool: 'eslint' | 'stylelint' | 'lighthouse', gate: 'on' | 'off'): BuildGateEdits {
  const planned = planBuildGate(from, tool, gate);
  assert.ok(planned.ok, JSON.stringify(planned));
  return planned.value;
}

test('each package manager names the script with its own runner, and build becomes an explicit chain', () => {
  const runners = [
    ['npm', 'npm run'],
    ['pnpm', 'pnpm run'],
    ['yarn', 'yarn'],
    ['bun', 'bun run'],
  ] as const;
  for (const [manager, runner] of runners) {
    const from = input({ dev: 'astro dev', build: 'astro build' }, { manager });
    assert.deepEqual(buildGates(from).eslint, { state: 'off' });
    const edits = plan(from, 'eslint', 'on');
    assert.deepEqual(edits.scripts, [
      { name: 'lint', command: 'eslint .' },
      { name: 'build', command: `${runner} lint && astro build` },
    ]);
    assert.deepEqual([...edits.record], [['lint', 'eslint .']]);
    assert.deepEqual(buildGates(applied(from, edits)).eslint, { state: 'on', script: 'lint', removable: true });
  }
});

test('both tools: ESLint first, Stylelint next, whichever is turned on first; off restores build byte for byte', () => {
  const original = '  astro check&&astro build ';
  const start = input({ build: original });
  const eslintFirst = applied(start, plan(start, 'eslint', 'on'));
  const both = applied(eslintFirst, plan(eslintFirst, 'stylelint', 'on'));
  assert.equal(both.scripts?.get('build'), '  npm run lint && npm run lint:css && astro check&&astro build ');
  assert.equal(both.scripts?.get('lint:css'), 'stylelint "**/*.{css,astro}" --ignore-pattern "dist/**" --allow-empty-input');
  const stylelintFirst = applied(start, plan(start, 'stylelint', 'on'));
  const bothAgain = applied(stylelintFirst, plan(stylelintFirst, 'eslint', 'on'));
  assert.equal(bothAgain.scripts?.get('build'), both.scripts?.get('build'));

  const eslintOff = applied(both, plan(both, 'eslint', 'off'));
  assert.equal(eslintOff.scripts?.get('build'), '  npm run lint:css && astro check&&astro build ');
  assert.equal(eslintOff.scripts?.has('lint'), false, 'the script Stacki added goes');
  const allOff = applied(eslintOff, plan(eslintOff, 'stylelint', 'off'));
  assert.deepEqual([...(allOff.scripts ?? [])], [['build', original]]);
  assert.equal(allOff.record.size, 0);
  assert.equal(buildGateRecordText(allOff.record), undefined, 'an empty record is no file');
});

test('a script that already runs the tool alone is reused, never overwritten; a taken name is never reused for something else', () => {
  const reused = input({ lint: 'eslint src --max-warnings 10', build: 'astro build' });
  const edits = plan(reused, 'eslint', 'on');
  assert.deepEqual(edits.scripts, [{ name: 'build', command: 'npm run lint && astro build' }]);
  assert.equal(edits.record.size, 0, 'the project’s own script is not recorded as Stacki’s');
  // Turning off takes the chain out and leaves the project's script alone.
  const off = plan(applied(reused, edits), 'eslint', 'off');
  assert.deepEqual(off.scripts, [{ name: 'build', command: 'astro build' }]);

  const lintIsSomethingElse = input({ lint: 'astro check', build: 'astro build' });
  assert.deepEqual(plan(lintIsSomethingElse, 'eslint', 'on').scripts, [
    { name: 'lint:js', command: 'eslint .' },
    { name: 'build', command: 'npm run lint:js && astro build' },
  ]);
  const fixer = input({ lint: 'eslint . --fix', 'lint:js': 'tsc', 'lint:eslint': 'echo', build: 'astro build' });
  assert.deepEqual(plan(fixer, 'eslint', 'on').scripts[0], { name: 'stacki:eslint', command: 'eslint .' }, 'a --fix script never runs in a build');
  const elsewhere = input({ check: 'stylelint "src/**/*.css"', build: 'astro build' });
  assert.deepEqual(plan(elsewhere, 'stylelint', 'on').scripts, [{ name: 'build', command: 'npm run check && astro build' }]);
});

test('a missing or complex build is manual, with the exact script and what build runs first', () => {
  assert.deepEqual(buildGates(input({ dev: 'astro dev' })).eslint, {
    state: 'manual',
    reason: 'no-build',
    script: { name: 'lint', command: 'eslint .', exists: false },
    run: 'npm run lint',
  });
  const complex = [
    'astro build; echo done',
    'astro build || true',
    'cross-env NODE_ENV=production astro build',
    'astro build | tee log',
    '(astro build)',
    'astro build > out',
    'a & b',
    'astro $(echo build)',
    'a && && b',
  ];
  for (const build of complex) {
    const gate = buildGates(input({ build, 'lint:css': 'stylelint "**/*.css"' }, { manager: 'pnpm' })).stylelint;
    assert.deepEqual(
      gate,
      { state: 'manual', reason: 'complex-build', script: { name: 'lint:css', command: 'stylelint "**/*.css"', exists: true }, run: 'pnpm run lint:css' },
      build,
    );
    assert.equal(planBuildGate(input({ build }), 'eslint', 'on').ok, false, build);
  }
  assert.equal(chainOf('astro check && astro build').kind, 'simple');
});

test('already on: through a script, directly, through npm prebuild; a gate Stacki cannot take out cleanly says so', () => {
  assert.deepEqual(buildGates(input({ build: 'eslint . && astro build' })).eslint, { state: 'on', removable: true });
  assert.deepEqual(plan(input({ build: 'eslint . && astro build' }), 'eslint', 'off').scripts, [{ name: 'build', command: 'astro build' }]);
  // A script that also does other work: turning it off would drop that too.
  assert.deepEqual(buildGates(input({ check: 'astro check && eslint .', build: 'npm run check && astro build' })).eslint, {
    state: 'on',
    script: 'check',
    removable: false,
  });
  assert.deepEqual(planBuildGate(input({ check: 'astro check && eslint .', build: 'npm run check && astro build' }), 'eslint', 'off'), {
    ok: false,
    error: { code: 'unsupported', detail: 'check' },
  });
  assert.deepEqual(buildGates(input({ build: 'eslint .' })).eslint, { state: 'on', removable: false }, 'a build that is only the lint keeps it');
  assert.deepEqual(buildGates(input({ prebuild: 'eslint .', build: 'astro build' })).eslint, { state: 'on', script: 'prebuild', removable: false });
  assert.equal(planBuildGate(input({ build: 'npm run lint && astro build', lint: 'eslint .' }), 'eslint', 'on').ok, false, 'on is nothing to do');
});

test('partly: pre scripts the manager skips, and a build that names a missing script', () => {
  const pre = input({ prebuild: 'npm run lint', lint: 'eslint .', build: 'astro build' }, { manager: 'pnpm' });
  assert.deepEqual(buildGates(pre).eslint, { state: 'partly', reason: 'pre-script-skipped', script: 'prebuild' });
  assert.deepEqual(plan(pre, 'eslint', 'on').scripts, [{ name: 'build', command: 'pnpm run lint && astro build' }]);
  const missing = input({ build: 'yarn lint:css && astro build' }, { manager: 'yarn' });
  assert.deepEqual(buildGates(missing).stylelint, { state: 'partly', reason: 'script-missing', script: 'lint:css' });
  const fixed = plan(missing, 'stylelint', 'on');
  assert.deepEqual(fixed.scripts, [{ name: 'lint:css', command: 'stylelint "**/*.{css,astro}" --ignore-pattern "dist/**" --allow-empty-input' }]);
  assert.equal(buildGates(applied(missing, fixed)).stylelint.state, 'on');
});

test('off keeps a script Stacki added once the person changed it or something else still runs it, and says why', () => {
  const start = input({ build: 'astro build' });
  const on = applied(start, plan(start, 'eslint', 'on'));
  const changed = { ...on, scripts: new Map([...(on.scripts ?? [])].map(([name, line]) => [name, name === 'lint' ? 'eslint src' : line] as const)) };
  const offChanged = plan(changed, 'eslint', 'off');
  assert.deepEqual(offChanged.kept, [{ script: 'lint', reason: 'changed' }]);
  assert.deepEqual(offChanged.scripts, [{ name: 'build', command: 'astro build' }]);
  assert.equal(offChanged.record.size, 0, 'a changed script is the person’s now');
  const used = { ...on, scripts: new Map([...(on.scripts ?? []), ['test', 'npm run lint && node test.js']]) };
  const offUsed = plan(used, 'eslint', 'off');
  assert.deepEqual(offUsed.kept, [{ script: 'lint', reason: 'used' }]);
  assert.deepEqual([...offUsed.record], [['lint', 'eslint .']], 'still Stacki’s, still recorded');
});

test('Lighthouse CI gets a script of its own for a CI, never a place in build', () => {
  const start = input({ build: 'astro build', lighthouse: 'echo taken' });
  const on = plan(start, 'lighthouse', 'on');
  assert.deepEqual(on.scripts, [{ name: 'lhci', command: 'lhci autorun' }]);
  const after = applied(start, on);
  assert.equal(after.scripts?.get('build'), 'astro build');
  assert.deepEqual(buildGates(after).lighthouse, { state: 'on', script: 'lhci', removable: true });
  assert.deepEqual(plan(after, 'lighthouse', 'off').scripts, [{ name: 'lhci', remove: true }]);
  assert.deepEqual(buildGates(input({ ci: 'lhci autorun --upload.target=temporary-public-storage' })).lighthouse, {
    state: 'on',
    script: 'ci',
    removable: false,
  });
});

test('not available until the tool is set up, or without package.json', () => {
  const setup = { eslint: 'not-installed', stylelint: 'no-config', lighthouse: 'config-error' } as const;
  assert.deepEqual(buildGates(input({ build: 'astro build' }, { setup })), {
    eslint: { state: 'unavailable', reason: 'not-installed' },
    stylelint: { state: 'unavailable', reason: 'no-config' },
    lighthouse: { state: 'unavailable', reason: 'config-error' },
  });
  assert.deepEqual(buildGates(input(undefined)).eslint, { state: 'unavailable', reason: 'no-package-json' });
  assert.deepEqual(planBuildGate(input({ build: 'astro build' }, { setup }), 'eslint', 'on'), { ok: false, error: { code: 'not-installed' } });
});

test('the record parses only its own shape', () => {
  assert.deepEqual([...parseBuildGateRecord({ scripts: { lint: 'eslint .' } })], [['lint', 'eslint .']]);
  for (const bad of [undefined, [], { scripts: [] }, { scripts: { lint: 3 } }, { scripts: { '': 'x' } }]) {
    assert.throws(() => parseBuildGateRecord(bad), JSON.stringify(bad));
  }
  assert.equal(buildGateRecordText(new Map([['lint', 'eslint .']])), '{\n  "scripts": {\n    "lint": "eslint ."\n  }\n}\n');
});
