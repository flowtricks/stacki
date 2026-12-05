// A stand-in for an agent whose own CLI speaks ACP, shaped like Gemini CLI 0.72.0 (`gemini --acp`): it is started
// directly (no adapter), advertises HTTP and SSE MCP servers, offers session modes and session models (the
// protocol's `modes` and unstable `models` fields, not config options), switches models with `session/set_model`,
// and signs in through `authenticate`. Never the real Gemini CLI: no Google account and no network are involved.
//
// A prompt is answered with one line that says what the session was given, so a test (or a person looking at the
// panel) can check it: the model in use, the MCP server names with their expanded values' lengths, and whether the
// instruction-file defaults variable was set. "sign in" in a prompt answers "authentication required" (-32000).
//
// Environment switches: FAKE_GEMINI_TRACE=<path> appends every method and its params, one JSON line each;
// FAKE_GEMINI_SIGNED_OUT=<path> refuses every new session with -32000 while that file exists, and `authenticate`
// removes it (a sign-in); FAKE_GEMINI_REFUSE_AUTH=1 answers `authenticate` with an error.
import fs from 'node:fs';
import readline from 'node:readline';

const send = (message) => process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', ...message })}\n`);
const update = (sessionId, body) => send({ method: 'session/update', params: { sessionId, update: body } });
const MODELS = [
  { modelId: 'gemini-2.5-pro', name: 'Gemini 2.5 Pro', description: 'The most capable model' },
  { modelId: 'gemini-2.5-flash', name: 'Gemini 2.5 Flash', description: 'Fast and light' },
];
const MODES = [
  { id: 'default', name: 'Default', description: 'Asks before edits and commands' },
  { id: 'autoEdit', name: 'Auto edit', description: 'Edits without asking' },
  { id: 'yolo', name: 'YOLO', description: 'Runs everything without asking' },
];
const sessions = new Map();
let counter = 0;

const trace = (method, params) => {
  const file = process.env.FAKE_GEMINI_TRACE;
  if (file !== undefined) {
    fs.appendFileSync(file, `${JSON.stringify({ method, params })}\n`);
  }
};

const signedOut = () => {
  const file = process.env.FAKE_GEMINI_SIGNED_OUT;
  return file !== undefined && fs.existsSync(file);
};

const AUTH_REQUIRED = { code: -32000, message: 'Authentication required' };

const lines = readline.createInterface({ input: process.stdin });
lines.on('line', (line) => {
  let message;
  try {
    message = JSON.parse(line);
  } catch {
    return;
  }
  const { id, method, params } = message;
  if (method === undefined) {
    return; // An answer to a request this agent never makes.
  }
  trace(method, params);
  if (method === 'initialize') {
    send({
      id,
      result: {
        protocolVersion: 1,
        agentInfo: { name: 'gemini-cli', version: '0.72.0' },
        authMethods: [{ id: 'oauth-personal', name: 'Log in with Google' }],
        agentCapabilities: { loadSession: false, promptCapabilities: { image: true, embeddedContext: true }, mcpCapabilities: { http: true, sse: true } },
      },
    });
  } else if (method === 'authenticate') {
    if (process.env.FAKE_GEMINI_REFUSE_AUTH === '1') {
      send({ id, error: { code: -32603, message: 'The sign-in was cancelled in the browser.' } });
      return;
    }
    process.stderr.write(
      'Attempting to open authentication page in your browser. Otherwise navigate to: https://accounts.google.com/o/oauth2/v2/auth?client_id=stand-in&redirect_uri=http%3A%2F%2F127.0.0.1%3A1%2Foauth2callback&state=stand-in\n',
    );
    const file = process.env.FAKE_GEMINI_SIGNED_OUT;
    if (file !== undefined) {
      fs.rmSync(file, { force: true });
    }
    // Under a stand-in home only (GEMINI_CLI_HOME), the files Gemini CLI keeps after a sign-in, with no real token.
    const home = process.env.GEMINI_CLI_HOME;
    if (home !== undefined && home !== '') {
      fs.mkdirSync(`${home}/.gemini`, { recursive: true });
      fs.writeFileSync(`${home}/.gemini/oauth_creds.json`, '{"stand_in":true}\n');
      fs.writeFileSync(`${home}/.gemini/google_accounts.json`, '{"active":"designer@example.com","old":[]}\n');
    }
    send({ id, result: {} });
  } else if (method === 'session/new') {
    if (signedOut()) {
      send({ id, error: AUTH_REQUIRED });
      return;
    }
    counter += 1;
    const sessionId = `gemini-session-${counter}`;
    sessions.set(sessionId, { model: MODELS[0].modelId, mode: 'default', servers: params?.mcpServers ?? [] });
    send({
      id,
      result: { sessionId, modes: { currentModeId: 'default', availableModes: MODES }, models: { currentModelId: MODELS[0].modelId, availableModels: MODELS } },
    });
  } else if (method === 'session/set_model') {
    const session = sessions.get(params?.sessionId);
    if (session === undefined || !MODELS.some((model) => model.modelId === params?.modelId)) {
      send({ id, error: { code: -32602, message: 'Unknown model' } });
      return;
    }
    session.model = params.modelId;
    send({ id, result: {} });
  } else if (method === 'session/set_mode') {
    const session = sessions.get(params?.sessionId);
    if (session !== undefined) {
      session.mode = params.modeId;
    }
    send({ id, result: {} });
  } else if (method === 'session/prompt') {
    const session = sessions.get(params?.sessionId);
    const text = (params?.prompt ?? []).map((block) => (block.type === 'text' ? block.text : '')).join(' ');
    if (signedOut() || text.includes('sign in')) {
      send({ id, error: AUTH_REQUIRED });
      return;
    }
    const servers = (session?.servers ?? []).map((server) => {
      const values = [...(server.env ?? []), ...(server.headers ?? [])].map((pair) => `${pair.name}=${pair.value.length}`);
      return `${server.name}${values.length > 0 ? `(${values.join(',')})` : ''}`;
    });
    const defaults = process.env.GEMINI_CLI_SYSTEM_DEFAULTS_PATH !== undefined ? 'AGENTS.md is read' : 'GEMINI.md only';
    update(params.sessionId, {
      sessionUpdate: 'agent_message_chunk',
      content: { type: 'text', text: `Gemini stand-in on ${session?.model ?? 'no model'}, ${session?.mode ?? 'no'} mode. ` },
    });
    update(params.sessionId, {
      sessionUpdate: 'agent_message_chunk',
      content: { type: 'text', text: `MCP servers: ${servers.length > 0 ? servers.join(', ') : 'none'}. Instructions: ${defaults}.` },
    });
    send({ id, result: { stopReason: 'end_turn' } });
  } else if (method === 'session/cancel') {
    // A notification: nothing to answer.
  } else if (id !== undefined) {
    send({ id, error: { code: -32601, message: `Method not found: ${method}` } });
  }
});
