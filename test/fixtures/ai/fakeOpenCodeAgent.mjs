// A stand-in for OpenCode's ACP agent, shaped like OpenCode 2.4.5 (`opencode acp`; packages/cli/src/acp/service.ts and
// packages/cli-rs/crates/acp/src/config_option.rs): it is started directly (no adapter), advertises HTTP MCP servers
// but not SSE, offers one auth method ("opencode-login", which collects nothing), and reports its settings as config
// options: `model` (provider/model ids), `effort` (the model's variants plus `default`) and `mode` (its agents,
// `build` and `plan`). Never the real OpenCode: no provider account, no key and no network are involved.
//
// A prompt is answered with one line that says what the session was given, so a test can check it: the model, effort
// and mode in use, and the MCP server names with their kinds and expanded values' lengths. "sign in" in a prompt
// answers "authentication required" (-32000), as OpenCode does when a provider needs a sign-in mid-prompt.
//
// Environment switch: FAKE_OPENCODE_TRACE=<path> appends every method and its params, one JSON line each.
import fs from 'node:fs';
import readline from 'node:readline';

const send = (message) => process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', ...message })}\n`);
const update = (sessionId, body) => send({ method: 'session/update', params: { sessionId, update: body } });
const MODELS = [
  { value: 'anthropic/claude-sonnet', name: 'Anthropic / Claude Sonnet' },
  { value: 'openai/gpt-5', name: 'OpenAI / GPT-5' },
];
const EFFORTS = ['low', 'high', 'max', 'default'];
const MODES = [
  { value: 'build', name: 'build', description: 'The default agent. Edits files and runs commands.' },
  { value: 'plan', name: 'plan', description: 'Explores and plans without editing files.' },
];
const sessions = new Map();
let counter = 0;

const trace = (method, params) => {
  const file = process.env.FAKE_OPENCODE_TRACE;
  if (file !== undefined) {
    fs.appendFileSync(file, `${JSON.stringify({ method, params })}\n`);
  }
};

const configOptions = (session) => [
  { id: 'model', name: 'Model', category: 'model', type: 'select', currentValue: session.model, options: MODELS },
  {
    id: 'effort',
    name: 'Effort',
    category: 'thought_level',
    type: 'select',
    currentValue: session.effort,
    options: EFFORTS.map((value) => ({ value, name: value.charAt(0).toUpperCase() + value.slice(1) })),
  },
  { id: 'mode', name: 'Session Mode', category: 'mode', type: 'select', currentValue: session.mode, options: MODES },
];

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
        agentInfo: { name: 'OpenCode', version: '2.4.5' },
        authMethods: [{ id: 'opencode-login', name: 'Login with opencode', description: 'Run `opencode auth login` in the terminal' }],
        agentCapabilities: { loadSession: true, promptCapabilities: { image: true, embeddedContext: true }, mcpCapabilities: { http: true, sse: false } },
      },
    });
  } else if (method === 'authenticate') {
    send({ id, result: {} });
  } else if (method === 'session/new') {
    counter += 1;
    const sessionId = `opencode-session-${counter}`;
    const session = { model: MODELS[0].value, effort: 'default', mode: 'build', servers: params?.mcpServers ?? [] };
    sessions.set(sessionId, session);
    send({ id, result: { sessionId, configOptions: configOptions(session) } });
  } else if (method === 'session/set_config_option') {
    const session = sessions.get(params?.sessionId);
    const option = session === undefined ? undefined : configOptions(session).find((candidate) => candidate.id === params?.configId);
    if (option === undefined || !option.options.some((choice) => choice.value === params?.value)) {
      send({ id, error: { code: -32602, message: 'Unknown option or value' } });
      return;
    }
    session[option.id] = params.value;
    send({ id, result: { configOptions: configOptions(session) } });
  } else if (method === 'session/prompt') {
    const session = sessions.get(params?.sessionId);
    const text = (params?.prompt ?? []).map((block) => (block.type === 'text' ? block.text : '')).join(' ');
    if (text.includes('sign in')) {
      send({ id, error: AUTH_REQUIRED });
      return;
    }
    const servers = (session?.servers ?? []).map((server) => {
      const values = [...(server.env ?? []), ...(server.headers ?? [])].map((pair) => `${pair.name}=${pair.value.length}`);
      const kind = server.type ?? 'stdio';
      return `${server.name}[${kind}]${values.length > 0 ? `(${values.join(',')})` : ''}`;
    });
    update(params.sessionId, {
      sessionUpdate: 'agent_message_chunk',
      content: {
        type: 'text',
        text: `OpenCode stand-in on ${session?.model ?? 'no model'}, ${session?.effort ?? 'no'} effort, ${session?.mode ?? 'no'} mode. `,
      },
    });
    update(params.sessionId, {
      sessionUpdate: 'agent_message_chunk',
      content: { type: 'text', text: `MCP servers: ${servers.length > 0 ? servers.join(', ') : 'none'}.` },
    });
    send({ id, result: { stopReason: 'end_turn' } });
  } else if (method === 'session/cancel') {
    // A notification: nothing to answer.
  } else if (id !== undefined) {
    send({ id, error: { code: -32601, message: `Method not found: ${method}` } });
  }
});
