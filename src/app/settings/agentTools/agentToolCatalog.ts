// The tools the New agent form offers by name (AgentToolsPicker.tsx), in the groups a designer thinks in, with
// the quick choices at the top. Pure data and lookups, kept apart from the picker so they can be tested.
//
// Every name here is one Claude Code's subagent `tools:` frontmatter accepts, checked against the tools
// reference and the subagents page of the Claude Code docs and the installed CLI (2.1.332): Read, Grep, Glob,
// Edit, Write, NotebookEdit, Bash, WebFetch, WebSearch and Agent (the Task tool was renamed Agent in 2.1.63;
// `Task` still works as an alias and is read back as a custom chip). A whole MCP server is `mcp__<server>__*`.
// The save itself accepts any name of the allowed characters (agentToolProblem in shared/properties/projectAgents.ts),
// so a name missing from this list is still kept, as a custom chip, never dropped.
import { assert } from '../../../../shared/core/assert';
import { MCP_LIMITS } from '../../../../shared/properties/mcpConfig';
import type { MessageKey } from '../../../lib/i18n/localeContext';

/** The groups the menu lists tools under, in menu order. */
export const TOOL_GROUPS = ['look', 'change', 'run', 'web', 'delegate'] as const;
export type ToolGroup = (typeof TOOL_GROUPS)[number];

/** What a tool can do to the project: `changes-files` and `runs-commands` carry a caution mark. */
export type ToolRisk = 'safe' | 'changes-files' | 'runs-commands';

export interface KnownTool {
  /** The name the agent file stores, exactly as Claude Code spells it. */
  readonly name: string;
  readonly group: ToolGroup;
  readonly risk: ToolRisk;
  /** A few plain words: the row's label. */
  readonly labelKey: MessageKey;
  /** What it does, in a sentence: the row's tooltip. */
  readonly tipKey: MessageKey;
}

export const KNOWN_TOOLS = [
  { name: 'Read', group: 'look', risk: 'safe', labelKey: 'settings.agents.tools.read', tipKey: 'settings.agents.tools.readTip' },
  { name: 'Grep', group: 'look', risk: 'safe', labelKey: 'settings.agents.tools.grep', tipKey: 'settings.agents.tools.grepTip' },
  { name: 'Glob', group: 'look', risk: 'safe', labelKey: 'settings.agents.tools.glob', tipKey: 'settings.agents.tools.globTip' },
  { name: 'Edit', group: 'change', risk: 'changes-files', labelKey: 'settings.agents.tools.edit', tipKey: 'settings.agents.tools.editTip' },
  { name: 'Write', group: 'change', risk: 'changes-files', labelKey: 'settings.agents.tools.write', tipKey: 'settings.agents.tools.writeTip' },
  {
    name: 'NotebookEdit',
    group: 'change',
    risk: 'changes-files',
    labelKey: 'settings.agents.tools.notebookEdit',
    tipKey: 'settings.agents.tools.notebookEditTip',
  },
  { name: 'Bash', group: 'run', risk: 'runs-commands', labelKey: 'settings.agents.tools.bash', tipKey: 'settings.agents.tools.bashTip' },
  { name: 'WebFetch', group: 'web', risk: 'safe', labelKey: 'settings.agents.tools.webFetch', tipKey: 'settings.agents.tools.webFetchTip' },
  { name: 'WebSearch', group: 'web', risk: 'safe', labelKey: 'settings.agents.tools.webSearch', tipKey: 'settings.agents.tools.webSearchTip' },
  { name: 'Agent', group: 'delegate', risk: 'safe', labelKey: 'settings.agents.tools.agent', tipKey: 'settings.agents.tools.agentTip' },
] as const satisfies readonly KnownTool[];

export const GROUP_KEYS = {
  look: 'settings.agents.tools.group.look',
  change: 'settings.agents.tools.group.change',
  run: 'settings.agents.tools.group.run',
  web: 'settings.agents.tools.group.web',
  delegate: 'settings.agents.tools.group.delegate',
} as const satisfies Readonly<Record<ToolGroup, MessageKey>>;

/** The quick choices: each a set of tools, each building on the one before. */
export const TOOL_PRESETS = [
  { id: 'read-only', tools: ['Read', 'Grep', 'Glob'], labelKey: 'settings.agents.tools.preset.readOnly', tipKey: 'settings.agents.tools.preset.readOnlyTip' },
  {
    id: 'edit',
    tools: ['Read', 'Grep', 'Glob', 'Edit', 'Write'],
    labelKey: 'settings.agents.tools.preset.edit',
    tipKey: 'settings.agents.tools.preset.editTip',
  },
  {
    id: 'commands',
    tools: ['Read', 'Grep', 'Glob', 'Edit', 'Write', 'Bash'],
    labelKey: 'settings.agents.tools.preset.commands',
    tipKey: 'settings.agents.tools.preset.commandsTip',
  },
] as const satisfies readonly { readonly id: string; readonly tools: readonly string[]; readonly labelKey: MessageKey; readonly tipKey: MessageKey }[];
export type ToolPreset = (typeof TOOL_PRESETS)[number];
export type ToolPresetId = ToolPreset['id'];

/** The catalogue entry for a tool name, compared exactly: the file stores names as Claude Code spells them. */
export function knownTool(name: string): KnownTool | undefined {
  return KNOWN_TOOLS.find((tool) => tool.name === name);
}

/** The catalogue's spelling of a typed name, so `read` becomes `Read`; the name as typed when it is not a known tool. */
export function canonicalToolName(typed: string): string {
  const lower = typed.toLowerCase();
  return KNOWN_TOOLS.find((tool) => tool.name.toLowerCase() === lower)?.name ?? typed;
}

/**
 * What a tool, known or not, can do to the project. A scoped rule (`Bash(git status:*)`) carries the risk of the tool
 * it scopes, so a custom chip that runs commands still wears the caution mark; any other name (an MCP tool) is unknown
 * to Stacki and wears none.
 */
export function toolRisk(name: string): ToolRisk {
  const open = name.indexOf('(');
  const base = open > 0 ? name.slice(0, open) : name;
  return knownTool(base)?.risk ?? 'safe';
}

/**
 * The name Claude Code gives an MCP server inside its tools' names: every character other than a letter, a digit, `_` or
 * `-` becomes `_`, as Claude Code normalizes it, so `my.server` lists as `mcp__my_server__*`.
 */
export function serverToolName(server: string): string {
  assert(server.length > 0, 'serverToolName: a server has a name');
  assert(server.length <= MCP_LIMITS.nameCharsMax, 'serverToolName: a server name is bounded');
  return `mcp__${server.replace(/[^A-Za-z0-9_-]/g, '_')}__*`;
}

/** One connected server as the menu offers it: every tool it has, by the `mcp__<server>__*` rule. */
export interface ServerChoice {
  readonly server: string;
  readonly name: string;
}

/**
 * The servers of the project's `.mcp.json` as menu rows, sorted by name, one per tool rule. Servers are never launched to
 * list their tools: a listing would start each server's process, so a server is offered whole.
 */
export function serverChoices(servers: readonly string[]): readonly ServerChoice[] {
  assert(servers.length <= MCP_LIMITS.serversMax, 'serverChoices: the server list is bounded');
  const seen = new Set<string>();
  const choices: ServerChoice[] = [];
  for (const server of [...servers].sort((left, right) => left.localeCompare(right))) {
    const name = serverToolName(server);
    if (!seen.has(name)) {
      seen.add(name);
      choices.push({ server, name });
    }
  }
  assert(choices.length <= servers.length, 'serverChoices: one row per server at most');
  return choices;
}
