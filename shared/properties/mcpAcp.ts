// The project's MCP servers (`.mcp.json`, in the panel's model: mcpConfig.ts) as ACP's `session/new` carries them,
// for an agent that takes its servers from the client instead of reading `.mcp.json` itself (Gemini CLI; agentHost.ts).
// Pure; the caller reads the file and the agent's environment.
//
// Why per session and not a file in Gemini's own format (`.gemini/settings.json`): Gemini CLI 0.72.0 merges the
// servers a session is given over its settings, by name (packages/cli/src/acp/acpSessionManager.ts), so the agent
// always sees `.mcp.json` as it is now, and Stacki writes no second copy into the person's project that could drift.
//
// `.mcp.json` names secrets as `${NAME}` (or `${NAME:-default}`), which Claude Code expands from its environment.
// ACP carries values, not references, so each reference is expanded here from the agent's environment, the same
// one the agent itself starts with. A server with a reference that has neither a value nor a default is left out
// and named, rather than started with the reference's text where its secret should be.
import { assert } from '../core/assert';
import { err, ok, type Result } from '../core/result';
import type { McpPair, McpServerConfig } from './mcpConfig';

/** One server as ACP's `McpServer` union spells it (https://agentclientprotocol.com/protocol/session-setup). */
export type AcpMcpServer =
  | {
      readonly name: string;
      readonly command: string;
      readonly args: readonly string[];
      readonly env: readonly { readonly name: string; readonly value: string }[];
    }
  | {
      readonly type: 'http' | 'sse';
      readonly name: string;
      readonly url: string;
      readonly headers: readonly { readonly name: string; readonly value: string }[];
    };

/** Which remote kinds the agent said it takes (`agentCapabilities.mcpCapabilities`); stdio is always taken. */
export interface AcpMcpCapabilities {
  readonly http: boolean;
  readonly sse: boolean;
}

export interface AcpMcpPlan {
  readonly servers: readonly AcpMcpServer[];
  /** Servers left out, and why: a reference with no value, or a remote kind the agent does not take. */
  readonly skipped: readonly { readonly name: string; readonly reason: 'missing-secret' | 'unsupported-transport' }[];
}

const REFERENCE = /\$\{([A-Za-z_][A-Za-z0-9_]*)(?::-([^}]*))?\}/g;

/** `value` with every `${NAME}` replaced from `environment`; an empty or unset name takes its `:-default`, if any. */
export function expandMcpValue(value: string, environment: Readonly<Record<string, string | undefined>>): Result<string, { readonly missing: string }> {
  let missing: string | undefined;
  const expanded = value.replace(REFERENCE, (_whole, name: string, fallback: string | undefined) => {
    const found = environment[name];
    if (found !== undefined && found !== '') {
      return found;
    }
    if (fallback !== undefined) {
      return fallback;
    }
    missing ??= name;
    return '';
  });
  return missing === undefined ? ok(expanded) : err({ missing });
}

/** The project's servers for one session, in file order, each expanded; what cannot be sent is named in `skipped`. */
export function acpMcpServers(
  entries: readonly { readonly name: string; readonly config: McpServerConfig }[],
  environment: Readonly<Record<string, string | undefined>>,
  capabilities: AcpMcpCapabilities,
): AcpMcpPlan {
  const servers: AcpMcpServer[] = [];
  const skipped: { readonly name: string; readonly reason: 'missing-secret' | 'unsupported-transport' }[] = [];
  for (const entry of entries) {
    const config = entry.config;
    if (config.transport !== 'stdio' && !capabilities[config.transport]) {
      skipped.push({ name: entry.name, reason: 'unsupported-transport' });
      continue;
    }
    const server = acpServer(entry.name, config, environment);
    if (server.ok) {
      servers.push(server.value);
    } else {
      skipped.push({ name: entry.name, reason: 'missing-secret' });
    }
  }
  assert(servers.length + skipped.length === entries.length, 'acpMcpServers: every server is sent or named');
  return { servers, skipped };
}

function acpServer(
  name: string,
  config: McpServerConfig,
  environment: Readonly<Record<string, string | undefined>>,
): Result<AcpMcpServer, { readonly missing: string }> {
  if (config.transport === 'stdio') {
    const command = expandMcpValue(config.command, environment);
    if (!command.ok) {
      return command;
    }
    const args: string[] = [];
    for (const argument of config.args) {
      const expanded = expandMcpValue(argument, environment);
      if (!expanded.ok) {
        return expanded;
      }
      args.push(expanded.value);
    }
    const env = expandPairs(config.env, environment);
    return env.ok ? ok({ name, command: command.value, args, env: env.value }) : env;
  }
  const url = expandMcpValue(config.url, environment);
  if (!url.ok) {
    return url;
  }
  const headers = expandPairs(config.headers, environment);
  return headers.ok ? ok({ type: config.transport, name, url: url.value, headers: headers.value }) : headers;
}

function expandPairs(
  pairs: readonly McpPair[],
  environment: Readonly<Record<string, string | undefined>>,
): Result<readonly { readonly name: string; readonly value: string }[], { readonly missing: string }> {
  const expanded: { readonly name: string; readonly value: string }[] = [];
  for (const pair of pairs) {
    const value = expandMcpValue(pair.value, environment);
    if (!value.ok) {
      return value;
    }
    expanded.push({ name: pair.name, value: value.value });
  }
  return ok(expanded);
}
