// Goal: GitHub's push delivery reaches the preview container only when GitHub signed it with the hook's
// secret and it moved Studio's own published branch; every other delivery is answered without waking it.
// The route does not exist until a secret is set.
// Method: the signature check, the payload parser and the branch rule run as plain functions against
// signatures made with Node's crypto, including the bytes as they turn invalid. Then the shipped Worker
// runs in workerd (workerRuntime.ts), whose container stub echoes what reached it: a signed push to
// `main` reaches it with the container token on the internal path; a bad signature, a ping, another
// branch, a deletion and a missing secret do not.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import {
  GITHUB_PUSH_INTERNAL_PATH,
  GITHUB_WEBHOOK_PATH,
  githubPushFollowed,
  githubSignatureValid,
  parseGitHubPush,
} from '../src/features/history/gitWorkspaceContract';
import { startWorkerRuntime, WORKER_TEST } from './workerRuntime';

// A fake secret for tests only; production reads it from `wrangler secret put GITHUB_WEBHOOK_SECRET`.
const SECRET = 'test-webhook-secret-0123456789';
const environment = { GITHUB_REPOSITORY: 'owner/site', GITHUB_BRANCH: 'main' } as const;

function signed(body: string, secret = SECRET): string {
  return 'sha256=' + createHmac('sha256', secret).update(body).digest('hex');
}
function push(fields: Readonly<Record<string, unknown>> = {}): string {
  return JSON.stringify({ ref: 'refs/heads/main', repository: { full_name: 'owner/site' }, deleted: false, ...fields });
}

test('a signature made with the secret over the exact body is valid', async () => {
  const body = push();
  const bytes = new TextEncoder().encode(body);
  assert.equal(await githubSignatureValid(SECRET, signed(body), bytes), true);
});

test('a signature over other bytes, with another secret or in another form is refused', async () => {
  const body = push();
  const bytes = new TextEncoder().encode(body);
  assert.equal(await githubSignatureValid(SECRET, signed(body + ' '), bytes), false, 'other body');
  assert.equal(await githubSignatureValid(SECRET, signed(body, SECRET + 'x'), bytes), false, 'other secret');
  assert.equal(await githubSignatureValid(SECRET, null, bytes), false, 'missing');
  assert.equal(await githubSignatureValid(SECRET, signed(body).replace('sha256=', 'sha1='), bytes), false, 'other algorithm');
  assert.equal(await githubSignatureValid(SECRET, signed(body).toUpperCase().replace('SHA256=', 'sha256='), bytes), false, 'upper case hex');
  assert.equal(await githubSignatureValid(SECRET, signed(body).slice(0, -2), bytes), false, 'truncated');
  assert.equal(await githubSignatureValid(SECRET, signed(body) + '00', bytes), false, 'too long');
});

test('a push payload is read for its ref, repository and deletion, and anything else is not a push', () => {
  assert.deepEqual(parseGitHubPush(push()), { ref: 'refs/heads/main', repository: 'owner/site', deleted: false });
  assert.equal(parseGitHubPush(push({ deleted: true }))?.deleted, true);
  assert.equal(parseGitHubPush('not json'), undefined);
  assert.equal(parseGitHubPush('null'), undefined);
  assert.equal(parseGitHubPush('[]'), undefined);
  assert.equal(parseGitHubPush(push({ ref: 7 })), undefined);
  assert.equal(parseGitHubPush(push({ repository: null })), undefined);
  assert.equal(parseGitHubPush(push({ repository: { full_name: 1 } })), undefined);
});

test('only a push to the published branch of Studio’s own repository is followed', () => {
  const followed = parseGitHubPush(push());
  assert.ok(followed);
  assert.equal(githubPushFollowed(followed, environment), true);
  assert.equal(githubPushFollowed({ ...followed, repository: 'Owner/Site' }, environment), true, 'GitHub names are case-insensitive');
  assert.equal(githubPushFollowed({ ...followed, ref: 'refs/heads/feature' }, environment), false);
  assert.equal(githubPushFollowed({ ...followed, ref: 'refs/tags/main' }, environment), false);
  assert.equal(githubPushFollowed({ ...followed, repository: 'owner/other' }, environment), false);
  assert.equal(githubPushFollowed({ ...followed, deleted: true }, environment), false);
  assert.equal(githubPushFollowed({ ...followed, ref: 'refs/heads/live' }, { ...environment, GITHUB_BRANCH: 'live' }), true);
});

test('the Worker hands a signed push to the container and answers everything else itself', async (context) => {
  const runtime = await startWorkerRuntime({ vars: { GITHUB_WEBHOOK_SECRET: SECRET } });
  context.after(() => runtime.dispose());
  const address = WORKER_TEST.studioOrigin + GITHUB_WEBHOOK_PATH;
  const deliver = async (event: string, body: string, signature = signed(body)) => {
    const response = await runtime.fetch(address, { method: 'POST', headers: { 'x-github-event': event, 'x-hub-signature-256': signature }, body });
    return { status: response.status, reached: response.headers.get('x-stub-preview') === 'reached', text: await response.text() };
  };
  const reached = await deliver('push', push());
  assert.equal(reached.reached, true);
  const echo: unknown = JSON.parse(reached.text);
  assert.ok(typeof echo === 'object' && echo !== null && 'url' in echo && 'token' in echo && 'method' in echo);
  assert.equal(echo.url, WORKER_TEST.studioOrigin + GITHUB_PUSH_INTERNAL_PATH);
  assert.equal(echo.token, WORKER_TEST.containerToken);
  assert.equal(echo.method, 'POST');

  const unsigned = await deliver('push', push(), 'sha256=' + '0'.repeat(64));
  assert.deepEqual([unsigned.status, unsigned.reached], [401, false]);
  const ping = await deliver('ping', '{"zen":"test"}');
  assert.deepEqual([ping.status, ping.reached], [204, false]);
  const other = await deliver('push', push({ ref: 'refs/heads/feature' }));
  assert.deepEqual([other.status, other.reached], [202, false]);
  const deleted = await deliver('push', push({ deleted: true }));
  assert.deepEqual([deleted.status, deleted.reached], [202, false]);
  const issue = await deliver('issues', push());
  assert.deepEqual([issue.status, issue.reached], [202, false]);
  const broken = await deliver('push', 'not json');
  assert.deepEqual([broken.status, broken.reached], [400, false]);
  const read = await runtime.fetch(address);
  assert.equal(read.status, 405);
  await read.text();
  // The internal path is the Worker's own: from outside it is an internal route without the token.
  const outside = await runtime.fetch(WORKER_TEST.studioOrigin + GITHUB_PUSH_INTERNAL_PATH, { method: 'POST' });
  assert.equal(outside.status, 403);
  await outside.text();
  assert.deepEqual(runtime.unexpectedLogs([]), []);
});

test('without a secret the webhook route does not exist', async (context) => {
  const runtime = await startWorkerRuntime();
  context.after(() => runtime.dispose());
  const body = push();
  const response = await runtime.fetch(WORKER_TEST.studioOrigin + GITHUB_WEBHOOK_PATH, {
    method: 'POST',
    headers: { 'x-github-event': 'push', 'x-hub-signature-256': signed(body) },
    body,
  });
  assert.equal(response.status, 404);
  assert.equal(response.headers.get('x-stub-preview'), null);
  await response.text();
});
