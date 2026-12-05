// Goal: the project's `.mcp.json` servers reach an agent session in ACP's own shape with every `${NAME}` expanded
// from the agent's environment, exactly as Claude Code would expand them, and a server that cannot be sent is left
// out and named rather than sent half-expanded. Negative space: an unset name, an empty value, a default, a
// reference inside longer text, and a remote kind the agent did not advertise.
// Methodology: acpMcpServers and expandMcpValue from dist/ on hand-built configs (the panel's model, mcpConfig.ts).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { acpMcpServers, expandMcpValue } from '#dist/shared/properties/mcpAcp.js';
import type { McpServerConfig } from '#dist/shared/properties/mcpConfig.js';

const BOTH = { http: true, sse: true } as const;

test('a reference expands from the environment, takes its default when unset or empty, and is missing otherwise', () => {
  assert.deepEqual(expandMcpValue('${KEY}', { KEY: 'v' }), { ok: true, value: 'v' });
  assert.deepEqual(expandMcpValue('Bearer ${KEY}', { KEY: 'v' }), { ok: true, value: 'Bearer v' }, 'inside longer text');
  assert.deepEqual(expandMcpValue('${KEY:-fallback}', {}), { ok: true, value: 'fallback' });
  assert.deepEqual(expandMcpValue('${KEY:-fallback}', { KEY: '' }), { ok: true, value: 'fallback' }, 'an empty value takes the default');
  assert.deepEqual(expandMcpValue('${KEY:-}', {}), { ok: true, value: '' }, 'an empty default is a value');
  assert.deepEqual(expandMcpValue('${KEY}', {}), { ok: false, error: { missing: 'KEY' } });
  assert.deepEqual(expandMcpValue('${KEY}', { KEY: '' }), { ok: false, error: { missing: 'KEY' } });
  assert.deepEqual(expandMcpValue('${A}-${B}', { A: '1' }), { ok: false, error: { missing: 'B' } });
  assert.deepEqual(expandMcpValue('plain $KEY text', { KEY: 'v' }), { ok: true, value: 'plain $KEY text' }, 'only the braced form is a reference');
});

test('servers become ACP’s shapes, in file order, and what cannot be sent is named', () => {
  const entries: readonly { readonly name: string; readonly config: McpServerConfig }[] = [
    { name: 'tool', config: { transport: 'stdio', command: 'npx', args: ['-y', 'pkg', '--key=${KEY}'], env: [{ name: 'TOKEN', value: '${TOKEN}' }] } },
    {
      name: 'web',
      config: { transport: 'http', url: 'https://mcp.example.com/${PATH_PART:-mcp}', headers: [{ name: 'Authorization', value: 'Bearer ${TOKEN}' }] },
    },
    { name: 'stream', config: { transport: 'sse', url: 'https://sse.example.com', headers: [] } },
    { name: 'lacking', config: { transport: 'stdio', command: 'node', args: [], env: [{ name: 'X', value: '${NOT_SET}' }] } },
  ];
  const plan = acpMcpServers(entries, { KEY: 'k', TOKEN: 't' }, BOTH);
  assert.deepEqual(plan.servers, [
    { name: 'tool', command: 'npx', args: ['-y', 'pkg', '--key=k'], env: [{ name: 'TOKEN', value: 't' }] },
    { type: 'http', name: 'web', url: 'https://mcp.example.com/mcp', headers: [{ name: 'Authorization', value: 'Bearer t' }] },
    { type: 'sse', name: 'stream', url: 'https://sse.example.com', headers: [] },
  ]);
  assert.deepEqual(plan.skipped, [{ name: 'lacking', reason: 'missing-secret' }]);
  const stdioOnly = acpMcpServers(entries, { KEY: 'k', TOKEN: 't' }, { http: false, sse: false });
  assert.deepEqual(
    stdioOnly.servers.map((server) => server.name),
    ['tool'],
  );
  assert.deepEqual(stdioOnly.skipped, [
    { name: 'web', reason: 'unsupported-transport' },
    { name: 'stream', reason: 'unsupported-transport' },
    { name: 'lacking', reason: 'missing-secret' },
  ]);
  assert.deepEqual(acpMcpServers([], {}, BOTH), { servers: [], skipped: [] });
});
