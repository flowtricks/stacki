// Goal: a request started before synchronous work reaches its server before that work, once the
// caller awaits yieldToSockets. The page edit's reply parses the whole page synchronously right
// after its write, and the dev server's `/__avb/touch` the write started used to wait for that
// parse (docs/perf/edit-latency.md): the canvas's compile began only after it.
// Method: a local HTTP server in a child process (the dev server is another process too) stamps each
// request it receives on the epoch clock and prints the stamp. A fetch is started, then the test blocks
// the loop for BLOCK_MS, as a parse would. Without the yield the server hears the request only after the
// block; with it, before the block ended. No wall-clock bound: the check is the order of two stamps.
// A fetch refused before it writes (a closed port) must leave the yield's set of unsent requests:
// the turns one later yield takes, counted by a loop turning beside it, show it ended at once.
const test = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const net = require('node:net');
const { yieldToSockets } = require('#dist/electron/lib/yieldToSockets.js');
const { waitFor } = require('../../helpers/waitFor.js');

const BLOCK_MS = 120;
const epochNow = () => performance.timeOrigin + performance.now();
const SERVER = `
const http = require('node:http');
const server = http.createServer((request, response) => {
  process.stdout.write('heard ' + (performance.timeOrigin + performance.now()) + '\\n');
  response.statusCode = 204;
  response.end();
});
server.listen(0, '127.0.0.1', () => process.stdout.write('port ' + server.address().port + '\\n'));
`;

function block(milliseconds) {
  const end = performance.now() + milliseconds;
  while (performance.now() < end) {
    // A synchronous parse, standing in.
  }
}

async function withServer(run) {
  const child = spawn(process.execPath, ['-e', SERVER], { stdio: ['ignore', 'pipe', 'inherit'] });
  const heard = [];
  let text = '';
  const port = await new Promise((resolve, reject) => {
    child.once('error', reject);
    child.stdout.on('data', (chunk) => {
      text += String(chunk);
      for (const line of text.split('\n').slice(0, -1)) {
        const [kind, value] = line.split(' ');
        if (kind === 'port') {
          resolve(Number(value));
        }
        if (kind === 'heard') {
          heard.push(Number(value));
        }
      }
      text = text.slice(text.lastIndexOf('\n') + 1);
    });
  });
  const url = `http://127.0.0.1:${port}/__avb/touch`;
  try {
    await fetch(url); // A warm pool, as the app's after its first touch.
    await heardCount(heard, 1);
    heard.length = 0;
    await run(url, heard);
  } finally {
    child.kill();
  }
}

// The server's stamp travels over its stdout, which can land after the response: wait for it.
const heardCount = (heard, count) =>
  waitFor({ what: `the server to have stamped ${count} request(s)`, read: () => heard.length, until: (length) => length >= count });

test('without the yield, a started fetch waits for the synchronous work after it', async () => {
  await withServer(async (url, heard) => {
    const done = fetch(url);
    const blockEnd = epochNow() + BLOCK_MS;
    block(BLOCK_MS);
    await done;
    await heardCount(heard, 1);
    assert.equal(heard.length, 1);
    assert.ok(heard[0] >= blockEnd - 1, 'the server heard it only once the block ended: the reason for the yield');
  });
});

test('after yieldToSockets, the server has the request before the synchronous work ends', async () => {
  await withServer(async (url, heard) => {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const done = fetch(url);
      await yieldToSockets();
      block(BLOCK_MS);
      const blockEnd = epochNow();
      await done;
      await heardCount(heard, attempt + 1);
      assert.equal(heard.length, attempt + 1, 'one request per fetch');
      assert.ok(heard[attempt] < blockEnd - BLOCK_MS / 2, `the request arrived while the block ran (attempt ${attempt})`);
    }
  });
});

test('a fetch that fails before writing does not hold later yields', async () => {
  const closedPort = await new Promise((resolve) => {
    const server = net.createServer().listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
  await assert.rejects(fetch(`http://127.0.0.1:${closedPort}/__avb/touch`));
  // Once nothing is unsent the yield ends after its first turn; a request left behind would hold it to the cap (40).
  assert.ok((await turnsOfYield()) <= 2, 'the refused request left the unsent set');
});

// The loop turns counted while one yield runs, by a counter turning alongside it.
async function turnsOfYield() {
  let ended = false;
  const yielded = yieldToSockets().then(() => {
    ended = true;
  });
  let turns = 0;
  for (; turns < 100 && !ended; turns += 1) {
    await new Promise((resolve) => setImmediate(resolve));
  }
  await yielded;
  return turns;
}
