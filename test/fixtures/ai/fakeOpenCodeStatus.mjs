// A stand-in for `opencode auth list` with a private server: it starts a child of its own (the server with the
// person's MCP servers), which nothing but a stop of the whole tree ends, then answers or hangs as told.
// FAKE_OPENCODE_TRACE gets one line per run, `{ args, server }`, once that child runs. FAKE_OPENCODE_MODE:
// - `hang`: never answers;
// - `old`: OpenCode 1, which knows neither `--format` nor `--standalone`: prints its help and fails, starting nothing;
// - `fail`: starts its server, then fails for another reason.
import { spawn } from 'node:child_process';
import { appendFileSync } from 'node:fs';

const trace = process.env.FAKE_OPENCODE_TRACE;
const mode = process.env.FAKE_OPENCODE_MODE;
if (trace === undefined) {
  throw new Error('fakeOpenCodeStatus: FAKE_OPENCODE_TRACE names the trace file');
}
const args = process.argv.slice(2);
const note = (server) => appendFileSync(trace, `${JSON.stringify({ args, server })}\n`);

if (mode === 'old') {
  note(undefined);
  process.stderr.write('opencode providers list\n\nlist providers and credentials\n\nUnknown arguments: format, standalone\n');
  process.exitCode = 1;
} else {
  const server = spawn(process.execPath, ['-e', 'setInterval(() => undefined, 1000)'], { stdio: 'ignore', windowsHide: true });
  server.once('spawn', () => {
    note(server.pid);
    if (mode === 'fail') {
      process.stderr.write('Standalone server exited before reporting readiness\n');
      process.exitCode = 1;
      server.kill();
    }
  });
}
