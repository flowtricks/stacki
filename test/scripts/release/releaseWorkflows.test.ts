// Goal: the release workflows only orchestrate. Every script they name exists and runs as
// `node --experimental-strip-types scripts/...mts`; the controller and the post chain run nothing
// else, and never interpolate an input into a shell line; the gates are wired as documented (the
// approval environment, the concurrency group, the dry-run default, the plan output that is the
// only switch for skipping tests, the shard matrix the release scripts count on).
// Methodology: parse the real workflow files with the YAML parser and assert on their structure,
// plus negative checks (each forbidden shape is described by the assertion that would catch it).
// actionlint is the syntax check; this test pins the repository's own rules.
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';
import { parse } from 'yaml';
import {
  CHECK_OPERATING_SYSTEMS,
  CHECK_SHARD_COUNT,
  REQUIRED_CHECK_JOBS,
  shardJobName,
  STATIC_CHECK_OPERATING_SYSTEMS,
  staticJobName,
  studioJobName,
  WINDOWS_RISK_JOB,
} from '../../../scripts/release/releaseStatus.mts';

type Node = Readonly<Record<string, unknown>>;

function asNode(value: unknown, label: string): Node {
  assert.ok(typeof value === 'object' && value !== null && !Array.isArray(value), `${label} is a mapping`);
  return Object.fromEntries(Object.entries(value));
}

function asList(value: unknown, label: string): readonly unknown[] {
  assert.ok(Array.isArray(value), `${label} is a list`);
  const list: readonly unknown[] = value;
  assert.ok(list.length <= 200, `${label} is bounded`);
  return list;
}

function workflow(name: string): Node {
  const source = readFileSync(`.github/workflows/${name}`, 'utf8');
  assert.ok(source.length < 100_000, `${name} exceeds the input limit`);
  return asNode(parse(source, { maxAliasCount: 0, uniqueKeys: true }), name);
}

function jobs(file: Node): Node {
  return asNode(file['jobs'], 'jobs');
}

function steps(job: unknown): readonly Node[] {
  return asList(asNode(job, 'job')['steps'], 'steps').map((step) => asNode(step, 'step'));
}

function runs(file: Node): readonly string[] {
  return Object.values(jobs(file))
    .flatMap((job) => steps(job).map((step) => step['run']))
    .filter((run): run is string => typeof run === 'string');
}

const WORKFLOWS = readdirSync('.github/workflows').filter((name) => name.endsWith('.yml'));

test('the workflows folder holds only workflow files', () => {
  assert.deepEqual(
    readdirSync('.github/workflows').filter((name) => !name.endsWith('.yml')),
    [],
    'stray files (such as sed backups) are not workflows',
  );
});

test('every script a workflow names exists, and TypeScript scripts run under type stripping', () => {
  for (const name of WORKFLOWS) {
    for (const run of runs(workflow(name))) {
      for (const match of run.matchAll(/(?:\.\.\/)?(?:dist\/)?scripts\/[\w/.-]+\.(?:mts|ts|js)/g)) {
        const reference = match[0];
        if (reference.includes('dist/')) {
          const source = reference.replace(/^(?:\.\.\/)?dist\//, '').replace(/\.js$/, '.ts');
          assert.ok(existsSync(source), `${name}: ${reference} has no source ${source}`);
        } else {
          assert.ok(existsSync(reference), `${name}: ${reference} does not exist`);
        }
      }
      for (const match of run.matchAll(/(\S+\s+)?(\S+\s+)?scripts\/[\w/.-]+\.mts/g)) {
        assert.match(match[0], /^node --experimental-strip-types scripts\//, `${name}: run .mts scripts as node --experimental-strip-types (${match[0]})`);
      }
    }
  }
});

test('the post chain runs only scripts, and passes inputs through the environment', () => {
  for (const run of runs(workflow('release-post.yml'))) {
    const allowed = /^node --experimental-strip-types scripts\/release\/\w+\.mts( .*)?$/.test(run) || run === 'npm ci --ignore-scripts';
    assert.ok(allowed, `release-post.yml: "${run}" is logic in YAML; put it in a script`);
    assert.doesNotMatch(run, /\$\{\{/, 'release-post.yml: interpolate nothing into a shell line; pass it as an env variable');
  }
  assert.equal(
    existsSync('.github/workflows/release-go.yml'),
    false,
    'the Release button needed settings that never existed; npm run release:ship replaced it',
  );
});

test('the post chain follows release.yml by name and never calls the npm publish as a reusable workflow', () => {
  assert.equal(workflow('release.yml')['name'], 'Release');
  const post = workflow('release-post.yml');
  const on = asNode(post['on'], 'on');
  assert.deepEqual(asNode(on['workflow_run'], 'workflow_run'), { workflows: ['Release'], types: ['completed'] });
  assert.deepEqual(post['concurrency'], { group: 'release-post', 'cancel-in-progress': false });
  for (const job of Object.values(jobs(post))) {
    assert.equal(asNode(job, 'job')['uses'], undefined, 'npm trusted publishing checks the top-level workflow: dispatch it, never `uses:` it');
  }
});

test('suite-triage.yml: follows the Full suite on main, runs only its script, and holds each write permission in one job', () => {
  assert.equal(workflow('suite.yml')['name'], 'Full suite');
  const file = workflow('suite-triage.yml');
  assert.deepEqual(asNode(file['on'], 'on'), { workflow_run: { workflows: ['Full suite'], types: ['completed'], branches: ['main'] } });
  assert.deepEqual(file['permissions'], { contents: 'read' });
  for (const run of runs(file)) {
    assert.match(run, /^node --experimental-strip-types scripts\/release\/suiteTriage\.mts --stage=(decide|report) /, `suite-triage.yml: "${run}" is logic in YAML; put it in the script`);
    assert.doesNotMatch(run, /\$\{\{/, 'suite-triage.yml: interpolate nothing into a shell line; pass it as an env variable');
  }
  const triage = jobs(file);
  const decide = asNode(triage['decide'], 'decide');
  const report = asNode(triage['report'], 'report');
  assert.match(String(decide['if']), /workflow_run\.conclusion == 'failure'/, 'only a red run is triaged');
  assert.match(String(decide['if']), /triggering_actor\.login != 'github-actions\[bot\]'/, 'a rerun the decide job waits for is not triaged twice');
  assert.equal(asNode(decide['permissions'], 'decide permissions')['actions'], 'write', 'decide reruns the failed jobs');
  assert.equal(asNode(decide['permissions'], 'decide permissions')['issues'], undefined, 'decide never writes the issue');
  assert.equal(asNode(report['permissions'], 'report permissions')['issues'], 'write', 'report writes the issue');
  assert.equal(asNode(report['permissions'], 'report permissions')['actions'], 'read', 'report never reruns');
  assert.equal(report['needs'], 'decide');
  assert.equal(report['if'], "needs.decide.outputs.decision == 'report'");
});

test('candidate.yml: the plan gates every build; nothing is published or retested; the final job needs every build', () => {
  const file = workflow('candidate.yml');
  assert.deepEqual(file['concurrency'], { group: 'candidate-${{ github.ref }}', 'cancel-in-progress': true }, 'a newer push supersedes an older candidate');
  assert.match(String(file['run-name']), /\(rehearsal\)/, 'promote.mts tells a rehearsal by its title');
  const candidate = jobs(file);
  for (const name of ['build-mac', 'build-windows', 'build-linux', 'build-studio']) {
    const job = asNode(candidate[name], name);
    assert.equal(job['if'], "needs.plan.outputs.build == 'true'", `${name} runs only for an unreleased version or a rehearsal`);
    const commands = steps(job).map((step) => String(step['run'] ?? ''));
    assert.ok(!commands.some((command) => /\bnpm test\b/.test(command)), `${name}: the suite lives in check.yml`);
    assert.ok(!commands.some((command) => /gh release|--publish (always|onTag)/.test(command)), `${name}: a candidate never publishes`);
    assert.ok(Number(job['timeout-minutes']) > 0, `${name} has a time bound`);
  }
  for (const name of ['build-mac', 'build-windows', 'build-linux']) {
    const commands = steps(candidate[name]).map((step) => String(step['run'] ?? ''));
    assert.ok(commands.includes('npm run build'), `${name} builds what it packages`);
    assert.ok(
      commands.some((command) => /^npx electron-builder --(mac|win|linux) --publish never$/.test(command)),
      `${name} packages without publishing`,
    );
  }
  const windows = steps(candidate['build-windows']);
  const normalize = windows.findIndex((step) => String(step['run'] ?? '').includes('candidate.mts --stage=normalize --directory=release'));
  assert.ok(normalize >= 0, 'the Windows installer takes the dashed name latest.yml gives it');
  assert.ok(normalize < windows.findIndex((step) => String(step['uses']).startsWith('actions/upload-artifact@')), 'renamed before it is kept');
  const linux = steps(candidate['build-linux'])
    .map((step) => String(step['run'] ?? ''))
    .join('\n');
  assert.match(linux, /linuxSmoke\.js \/opt\/Stacki\/stacki/, 'the deb install smoke test stays');
  assert.match(linux, /squashfs-root\/AppRun/, 'the AppImage smoke test stays');
  const install = steps(candidate['build-linux']).find((step) => asNode(step['with'] ?? {}, 'with')['name'] === 'linux-install-smoke');
  assert.match(String(asNode(install?.['with'], 'with')['path']), /dist\/scripts\/release\/packagedSmoke\.js/, 'the install job gets the module linuxSmoke.js loads');
  // macOS and Windows start the real packaged app after it is signed (and notarized), before it is kept.
  const mac = steps(candidate['build-mac']);
  const macSmoke = mac.findIndex((step) => /^node dist\/scripts\/release\/packagedSmoke\.js "release\/mac-arm64\/Stacki\.app\/Contents\/MacOS\/Stacki"$/.test(String(step['run'] ?? '')));
  assert.ok(macSmoke > mac.findIndex((step) => String(step['run'] ?? '').startsWith('npx electron-builder --mac')), 'the macOS smoke test runs on the signed app');
  assert.ok(macSmoke < mac.findIndex((step) => String(step['uses']).startsWith('actions/upload-artifact@')), 'and before the files are kept');
  const windowsSmoke = windows.findIndex((step) => /packagedSmoke\.js/.test(String(step['run'] ?? '')));
  assert.ok(windowsSmoke > normalize, 'the Windows smoke test installs the installer the release ships');
  assert.match(String(windows[windowsSmoke]?.['run']), /'\/S', "\/D=\$target"/, 'a silent install into a known folder');
  assert.ok(windowsSmoke < windows.findIndex((step) => String(step['uses']).startsWith('actions/upload-artifact@')));
  const final = asNode(candidate['candidate'], 'candidate');
  assert.deepEqual(final['needs'], ['plan', 'build-mac', 'build-windows', 'build-linux', 'test-linux-install', 'build-studio']);
  assert.equal(candidate['nightly-suites'], undefined, 'since 1.4.25 no suite blocks a candidate: they run locally and nightly');
  assert.equal(final['if'], undefined, 'skipped builds skip the final job, which is what promote.mts reads');
  assert.ok(steps(final).some((step) => String(step['run'] ?? '').includes('candidate.mts --stage=assets')));
});

test('release.yml: proves the candidate first, rebuilds and retests nothing, and uploads only on a tag push', () => {
  const file = workflow('release.yml');
  const on = asNode(file['on'], 'on');
  assert.deepEqual(asNode(on['push'], 'push'), { tags: ['v*'] });
  const publish = steps(asNode(jobs(file)['publish'], 'publish'));
  const commands = publish.map((step) => String(step['run'] ?? ''));
  assert.ok(!commands.some((command) => /\bnpm (test|ci|run build)\b|electron-builder/.test(command)), 'promotion never rebuilds or retests');
  const prove = publish.findIndex((step) => step['id'] === 'prove');
  const firstDownload = publish.findIndex((step) => String(step['uses']).startsWith('actions/download-artifact@'));
  const firstUpload = publish.findIndex((step) => String(step['run'] ?? '').includes('gh release upload'));
  assert.ok(prove >= 0);
  assert.ok(prove < firstDownload, 'the proof comes before any download');
  assert.ok(firstDownload < firstUpload, 'the files come from the candidate run');
  assert.match(String(publish[prove]?.['run']), /^node --experimental-strip-types scripts\/release\/promote\.mts /);
  for (const step of publish.filter((candidate) => String(candidate['uses']).startsWith('actions/download-artifact@'))) {
    assert.equal(asNode(step['with'], 'with')['run-id'], '${{ steps.prove.outputs.candidate_run_id }}');
  }
  for (const step of publish.filter((candidate) => /gh release (upload|edit|create)|gh workflow run/.test(String(candidate['run'] ?? '')))) {
    assert.equal(step['if'], "steps.target.outputs.dry_run == 'false'", `${String(step['name'])} is skipped in a dry run`);
  }
  assert.ok(
    !commands.some((command) => command.includes('deploy.yml')),
    'no site deploy at promote time: npm does not have the version yet (Release post deploys it after wait-npm)',
  );
  const post = jobs(workflow('release-post.yml'));
  assert.deepEqual(asNode(post['deploy-site'], 'deploy-site')['needs'], ['resolve', 'wait-npm'], 'the site deploys after npm shows the version');
  const target = String(publish.find((step) => step['id'] === 'target')?.['run']);
  assert.match(target, /if \[ "\$EVENT" = push \]/, 'only a tag push is a real promotion');
});

test('publish-create-stacki: the plan switches only the suite; build, pack and publish always run', () => {
  const file = jobs(workflow('publish-create-stacki.yml'));
  const build = steps(file['build']);
  const publish = steps(file['publish']);
  const planIndex = build.findIndex((step) => step['id'] === 'plan');
  const testIndex = build.findIndex((step) => String(step['run'] ?? '').includes('npm test'));
  assert.ok(planIndex >= 0);
  assert.ok(planIndex < testIndex);
  assert.equal(build[testIndex]?.['if'], "steps.plan.outputs.run_tests == 'true'");
  for (const step of [
    build.find((candidate) => candidate['run'] === 'npm run create-stacki:build'),
    build.find((candidate) => candidate['id'] === 'pack'),
    publish.find((candidate) => String(candidate['run'] ?? '').startsWith('npm publish "./package/${TARBALL}" --access public')),
  ]) {
    assert.ok(step !== undefined, 'the build, the pack and the publish each have a step');
    assert.equal(step['if'], undefined, 'never skipped');
  }
});

test('publish-create-stacki: only jobs that run no dependency code can publish', () => {
  const file = workflow('publish-create-stacki.yml');
  assert.deepEqual(file['permissions'], { contents: 'read' }, 'no job inherits the publish permission');
  const build = asNode(jobs(file)['build'], 'build');
  assert.deepEqual(build['permissions'], { contents: 'read', actions: 'read' });
  for (const name of ['preflight', 'publish']) {
    const job = asNode(jobs(file)[name], name);
    assert.deepEqual(job['permissions'], { 'id-token': 'write' }, `${name} holds only the publish permission`);
    for (const step of steps(job)) {
      assert.doesNotMatch(String(step['uses'] ?? ''), /^actions\/checkout@/, `${name} checks out no code`);
      for (const line of String(step['run'] ?? '').split('\n')) {
        if (/\bnpm (ci|install|i|exec|run|test)\b|\bnpx\b/.test(line)) {
          assert.match(line, /^npm install --global npm@\d+\.\d+\.\d+ --ignore-scripts$/, `${name} installs only an exact npm`);
        }
      }
    }
  }
  assert.equal(asNode(jobs(file)['publish'], 'publish')['needs'], 'build');
});

test('every action is pinned to a full commit SHA', () => {
  for (const name of WORKFLOWS) {
    for (const job of Object.values(jobs(workflow(name)))) {
      for (const step of steps(job)) {
        if (step['uses'] !== undefined) {
          assert.match(String(step['uses']), /^[\w.-]+\/[\w./-]+@[0-9a-f]{40}$/, `${name}: pin ${String(step['uses'])} to a commit`);
        }
      }
    }
  }
});

test('check.yml is the release gate: the jobs release:ship and promote.mts require, no macOS runner, no shard', () => {
  const file = workflow('check.yml');
  const on = asNode(file['on'], 'on');
  assert.ok('pull_request' in on, 'every pull request');
  assert.deepEqual(asNode(on['push'], 'push'), { branches: ['main'] });
  const check = jobs(file);
  const names = Object.values(check).map((job) => String(asNode(job, 'job')['name'] ?? ''));
  assert.deepEqual(['policy', ...names.filter((name) => name.length > 0)], [...REQUIRED_CHECK_JOBS], 'one job per required name, under that name');
  assert.deepEqual(Object.keys(check), ['policy', 'static', 'windows-risk']);
  for (const [name, job] of Object.entries(check)) {
    assert.ok(Number(asNode(job, name)['timeout-minutes']) <= 20, `${name} is bounded and fast`);
    assert.notEqual(asNode(job, name)['runs-on'], 'macos-latest', `${name}: Check holds no macOS runner, so the Candidate macOS build never queues behind it`);
    assert.ok(!steps(job).some((step) => /--shard=|--checks=studio|--tier=/.test(String(step['run'] ?? ''))), `${name}: the full suite is suite.yml's`);
  }
  assert.ok(steps(check['policy']).some((step) => step['run'] === 'node --experimental-strip-types scripts/release/windowsRiskScan.mts'), 'the Windows risk scan runs on every push');
  assert.ok(steps(check['static']).some((step) => String(step['run'] ?? '').endsWith('npm test -- --checks=desktop')));
  const risk = asNode(check['windows-risk'], 'windows-risk');
  assert.equal(risk['name'], WINDOWS_RISK_JOB);
  assert.equal(risk['runs-on'], 'windows-latest');
  const riskSteps = steps(risk);
  const list = riskSteps.findIndex((step) => step['run'] === 'node --experimental-strip-types scripts/release/windowsRiskSuites.mts');
  const runSuites = riskSteps.findIndex((step) => step['run'] === 'npm test -- $SUITES');
  assert.ok(list >= 0);
  assert.ok(list < runSuites, 'the list is made, then run');
  assert.equal(riskSteps[list]?.['id'], 'risk');
  assert.deepEqual(riskSteps[runSuites]?.['env'], { SUITES: '${{ steps.risk.outputs.suites }}' }, 'the list arrives through the environment, never interpolated');
  assert.equal(riskSteps[runSuites]?.['shell'], 'bash', 'bash splits the list into suite names on Windows too');
});

test('suite.yml: the full suite nightly and on demand, the shard matrix and the aggregate names checkShards reads; never a release gate', () => {
  const file = workflow('suite.yml');
  const on = asNode(file['on'], 'on');
  assert.deepEqual(Object.keys(on).sort(), ['schedule', 'workflow_dispatch'], 'not on push or pull request: it blocks nothing');
  const suite = jobs(file);
  const shard = asNode(suite['shard'], 'shard');
  const matrix = asNode(asNode(shard['strategy'], 'strategy')['matrix'], 'matrix');
  assert.deepEqual(
    matrix['shard'],
    Array.from({ length: CHECK_SHARD_COUNT }, (_, index) => index + 1),
  );
  assert.deepEqual(matrix['os'], [...CHECK_OPERATING_SYSTEMS]);
  assert.equal(String(shard['name']).replace('${{ matrix.os }}', 'ubuntu-latest').replace('${{ matrix.shard }}', '2'), shardJobName('ubuntu-latest', 2));
  const checks = asNode(suite['static'], 'static');
  assert.equal(String(checks['name']).replace('${{ matrix.os }}', 'ubuntu-latest'), staticJobName('ubuntu-latest'));
  assert.deepEqual(
    asNode(asNode(checks['strategy'], 'strategy')['matrix'], 'matrix')['os'],
    [...STATIC_CHECK_OPERATING_SYSTEMS],
    'static checks on Linux only',
  );
  assert.ok(steps(checks).some((step) => String(step['run'] ?? '').endsWith('npm test -- --checks=desktop')));
  const studio = asNode(suite['studio'], 'studio');
  assert.equal(String(studio['name']).replace('${{ matrix.os }}', 'windows-latest'), studioJobName('windows-latest'));
  assert.ok(steps(studio).some((step) => String(step['run'] ?? '').endsWith('npm test -- --checks=studio')));
  assert.ok(Number(studio['timeout-minutes']) >= 25, 'Studio verify has room above its 25-minute gate limit');
  const aggregate = asNode(suite['test'], 'test');
  assert.deepEqual(aggregate['needs'], ['static', 'studio', 'shard'], 'the aggregate waits for the checks and every shard');
  assert.equal(aggregate['name'], 'test (${{ matrix.os }})');
  assert.equal(aggregate['if'], '${{ !cancelled() }}');
  assert.deepEqual(asNode(asNode(aggregate['strategy'], 'strategy')['matrix'], 'matrix')['os'], [...CHECK_OPERATING_SYSTEMS]);
  const shardRuns = steps(shard).map((step) => String(step['run'] ?? ''));
  assert.ok(shardRuns.some((run) => run.endsWith('npm test -- --shard=${{ matrix.shard }}/4')));
  assert.equal(CHECK_SHARD_COUNT, 4, 'the `/4` in suite.yml and this count change together');
  assert.equal(suite['report'], undefined, 'a red night is triaged after the run completes (suite-triage.yml), never reported from inside it');
  for (const name of ['check.yml', 'candidate.yml', 'release.yml', 'release-post.yml']) {
    assert.doesNotMatch(readFileSync(`.github/workflows/${name}`, 'utf8'), /workflows\/suite\.yml|needs:.*suite/, `${name} does not wait for the full suite`);
  }
});
