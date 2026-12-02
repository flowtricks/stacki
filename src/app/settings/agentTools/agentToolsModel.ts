// The tool picker's rules (AgentToolsPicker.tsx), pure so they can be tested without a browser: what a quick choice
// does to the selection, what a typed tool name must look like, and the menu's rows for what is typed. The selection
// is the list the agent file stores, in the order it was chosen; a name the catalogue does not know is kept as typed.
import { assert } from '../../../../shared/core/assert';
import { PROJECT_AGENT_LIMITS, agentToolProblem } from '../../../../shared/properties/projectAgents';
import { KNOWN_TOOLS, TOOL_PRESETS, canonicalToolName, type KnownTool, type ServerChoice, type ToolPreset, type ToolPresetId } from './agentToolCatalog';

/** Whether a quick choice's tools are all chosen (`on`), some are (`some`), or none (`off`). */
export type PresetState = 'on' | 'some' | 'off';

export function presetState(preset: ToolPreset, selected: readonly string[]): PresetState {
  assert(preset.tools.length > 0, 'presetState: a quick choice names tools');
  const chosen = preset.tools.filter((tool) => selected.includes(tool)).length;
  if (chosen === preset.tools.length) {
    return 'on';
  }
  return chosen === 0 ? 'off' : 'some';
}

/**
 * A quick choice pressed: when all its tools are chosen it takes them all off again; otherwise it adds the ones missing,
 * after those already chosen, up to the limit on tools.
 */
export function togglePreset(id: ToolPresetId, selected: readonly string[]): readonly string[] {
  const preset = TOOL_PRESETS.find((each) => each.id === id);
  assert(preset !== undefined, 'togglePreset: the quick choice exists');
  let next: readonly string[];
  if (presetState(preset, selected) === 'on') {
    next = selected.filter((tool) => !preset.tools.some((each) => each === tool));
  } else {
    const missing = preset.tools.filter((tool) => !selected.includes(tool));
    next = [...selected, ...missing].slice(0, PROJECT_AGENT_LIMITS.toolsMax);
  }
  assert(next.length <= PROJECT_AGENT_LIMITS.toolsMax, 'togglePreset: the selection stays within the tool limit');
  return next;
}

/** One tool chosen or unchosen. Choosing past the limit leaves the selection as it was; the picker says why. */
export function toggleTool(name: string, selected: readonly string[]): readonly string[] {
  assert(agentToolProblem(name) === undefined, 'toggleTool: only a writable name is toggled');
  if (selected.includes(name)) {
    return selected.filter((tool) => tool !== name);
  }
  if (selected.length < PROJECT_AGENT_LIMITS.toolsMax) {
    return [...selected, name];
  }
  return selected;
}

/** Why a typed tool cannot be added. The picker words each code in a toast. */
export type CustomToolProblem = 'empty' | 'format' | 'too-long' | 'duplicate' | 'too-many';

// One tool name, optionally scoped by one rule in brackets (`Bash(git status:*)`, `Read(./docs/**)`), or a whole MCP
// server's tools (`mcp__github__*`). Commas, quotes, semicolons, line breaks and nested brackets never fit, so a typed
// list or anything that reads like a command is refused instead of being written into the file's frontmatter.
const TOOL_SHAPE = /^(?:mcp__[A-Za-z0-9_-]+__\*|[A-Za-z][A-Za-z0-9_-]*(?:\([^()]*\S[^()]*\))?)$/;

/** The typed name as the selection would store it, or why it cannot be. */
export function customTool(
  typed: string,
  selected: readonly string[],
): { readonly ok: true; readonly name: string } | { readonly ok: false; readonly problem: CustomToolProblem } {
  const trimmed = typed.trim();
  const shared = agentToolProblem(trimmed);
  if (shared !== undefined) {
    return { ok: false, problem: shared };
  }
  if (!TOOL_SHAPE.test(trimmed)) {
    return { ok: false, problem: 'format' };
  }
  const name = canonicalToolName(trimmed);
  if (selected.some((tool) => tool.toLowerCase() === name.toLowerCase())) {
    return { ok: false, problem: 'duplicate' };
  }
  if (selected.length >= PROJECT_AGENT_LIMITS.toolsMax) {
    return { ok: false, problem: 'too-many' };
  }
  assert(agentToolProblem(name) === undefined, 'customTool: an accepted name is one the save accepts');
  return { ok: true, name };
}

/** One row of the menu, in the order the keyboard walks them. */
export type PickerRow =
  | { readonly kind: 'preset'; readonly preset: ToolPreset }
  | { readonly kind: 'tool'; readonly tool: KnownTool }
  | { readonly kind: 'server'; readonly choice: ServerChoice }
  | { readonly kind: 'add'; readonly typed: string };

/**
 * The rows for what is typed. With nothing typed: the quick choices, every tool by group, the connected servers, and
 * "Add your own…". With text: the tools and servers it matches (by name or by the words `wordsOf` gives a tool), and,
 * when the text is not exactly one of them, a row that adds it as typed.
 */
export function pickerRows(query: string, servers: readonly ServerChoice[], wordsOf: (tool: KnownTool) => string): readonly PickerRow[] {
  const needle = query.trim().toLowerCase();
  const rows: PickerRow[] = [];
  if (needle === '') {
    rows.push(...TOOL_PRESETS.map((preset) => ({ kind: 'preset' as const, preset })));
  }
  const tools = KNOWN_TOOLS.filter((tool) => needle === '' || tool.name.toLowerCase().includes(needle) || wordsOf(tool).toLowerCase().includes(needle));
  rows.push(...tools.map((tool) => ({ kind: 'tool' as const, tool })));
  const connected = servers.filter((choice) => needle === '' || choice.server.toLowerCase().includes(needle) || choice.name.toLowerCase().includes(needle));
  rows.push(...connected.map((choice) => ({ kind: 'server' as const, choice })));
  const exact = KNOWN_TOOLS.some((tool) => tool.name.toLowerCase() === needle) || servers.some((choice) => choice.name.toLowerCase() === needle);
  if (!exact) {
    rows.push({ kind: 'add', typed: query.trim() });
  }
  assert(rows.length <= TOOL_PRESETS.length + KNOWN_TOOLS.length + servers.length + 1, 'pickerRows: one row per choice at most');
  return rows;
}

/** The name a row chooses, for the rows that choose one. */
export function rowToolName(row: PickerRow): string | undefined {
  switch (row.kind) {
    case 'tool':
      return row.tool.name;
    case 'server':
      return row.choice.name;
    case 'preset':
    case 'add':
      return undefined;
    default: {
      const exhaustive: never = row;
      return exhaustive;
    }
  }
}
