// Goal: the Durable Object follows every GitHub push. A push that arrives while a follow runs is never dropped, never
// starts a second follow beside the running one, and pushes keep being followed for as long as they keep arriving.
// Method: the loop (cloudflare/githubFollowLoop.ts) is driven with a fake follow whose each call waits on a gate the test
// opens; pushes are requested while a follow is held open. The count of follows and the reports prove what ran, and the
// negative space covers a failing follow and the runaway guard.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GitHubFollowLoop, GITHUB_FOLLOW_LIMITS } from '../src/cloudflare/githubFollowLoop';

type Report = Parameters<ConstructorParameters<typeof GitHubFollowLoop>[1]>[0];

function harness(options: { readonly fail?: (round: number) => boolean; readonly duringFollow?: (round: number) => void } = {}) {
  const reports: Report[] = [];
  const gates: (() => void)[] = [];
  let follows = 0;
  let loop: Promise<void> | undefined;
  const followLoop = new GitHubFollowLoop(
    async () => {
      follows++;
      const round = follows;
      options.duringFollow?.(round);
      await new Promise<void>((resolve) => gates.push(resolve));
      if (options.fail?.(round)) {
        throw new Error('GitHub unavailable');
      }
    },
    (event) => reports.push(event),
  );
  const push = () =>
    followLoop.request((started) => {
      loop = started;
    });
  // Lets the follow that is waiting finish, then waits for the loop to reach its next follow or its end.
  const finishFollow = async () => {
    const gate = gates.shift();
    assert.ok(gate, 'a follow is waiting');
    gate();
    await new Promise((resolve) => setImmediate(resolve));
  };
  return { push, finishFollow, reports, follows: () => follows, loop: () => loop, waiting: () => gates.length };
}

test('one push follows once and leaves the loop idle', async () => {
  const run = harness();
  assert.equal(run.push(), 'started');
  await run.finishFollow();
  await run.loop();
  assert.equal(run.follows(), 1);
  assert.deepEqual(run.reports, []);
  assert.equal(run.push(), 'started', 'the next push starts a new run');
  await run.finishFollow();
  await run.loop();
});

test('pushes during one follow collapse into one more follow', async () => {
  const run = harness();
  run.push();
  assert.equal(run.push(), 'pending');
  assert.equal(run.push(), 'pending');
  assert.equal(run.waiting(), 1, 'never two follows at once');
  await run.finishFollow();
  assert.equal(run.follows(), 2);
  await run.finishFollow();
  await run.loop();
  assert.equal(run.follows(), 2);
});

test('a push during the second and later follows is still followed', async () => {
  // The bug this pins: the loop used to stop after two follows, dropping a push that arrived during the second.
  const run = harness();
  run.push();
  for (let round = 1; round <= 5; round++) {
    assert.equal(run.push(), 'pending', `push during follow ${round}`);
    await run.finishFollow();
    assert.equal(run.follows(), round + 1);
  }
  await run.finishFollow();
  await run.loop();
  assert.equal(run.follows(), 6);
  assert.deepEqual(run.reports, []);
});

test('a failed follow is reported and a push that arrived during it still gets its own follow', async () => {
  const run = harness({ fail: (round) => round === 1 });
  run.push();
  run.push();
  await run.finishFollow();
  assert.deepEqual(run.reports, [{ kind: 'failed', error: 'Error: GitHub unavailable' }]);
  assert.equal(run.follows(), 2);
  await run.finishFollow();
  await run.loop();
  assert.equal(run.push(), 'started', 'the loop is idle after a failure');
  await run.finishFollow();
  await run.loop();
});

test('a failed follow with nothing pending ends the run', async () => {
  const run = harness({ fail: () => true });
  run.push();
  await run.finishFollow();
  await run.loop();
  assert.equal(run.follows(), 1);
  assert.equal(run.reports.length, 1);
});

test('a push storm past the runaway guard is reported, not followed forever', async () => {
  let push: () => unknown = () => undefined;
  const run = harness({ duringFollow: () => push() });
  push = run.push;
  run.push();
  for (let round = 1; round <= GITHUB_FOLLOW_LIMITS.roundsMax; round++) {
    await run.finishFollow();
  }
  await run.loop();
  assert.equal(run.follows(), GITHUB_FOLLOW_LIMITS.roundsMax);
  assert.deepEqual(run.reports, [{ kind: 'runaway', rounds: GITHUB_FOLLOW_LIMITS.roundsMax }]);
  push = () => undefined;
  assert.equal(run.push(), 'started', 'the loop is idle again for the next push');
  await run.finishFollow();
  await run.loop();
});
