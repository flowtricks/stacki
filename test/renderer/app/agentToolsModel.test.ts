// Goal: the agent form's tool picker (src/app/settings/agentTools) chooses exactly what Claude Code's `tools:` accepts
// and stores exactly what the agent file stored before: quick choices add their missing tools and, when all are chosen,
// take them all off again; a typed tool is accepted only in the shapes a tool name or rule has (`Read`,
// `mcp__server__tool`, `mcp__server__*`, `Bash(git status:*)`) and refused when empty, malformed, injection-like,
// too long, a duplicate or past the tool limit; the menu's rows follow what is typed; connected MCP servers are
// offered whole under Claude Code's normalized name. Round trip: an existing agent's tools, names the catalogue does not
// know included, become chips and are written back unchanged, through the generated Claude file and its frontmatter.
// Codex: the generated Codex file never carries the tools, whatever the picker chose.
// Method: bundle the pure modules through the renderer's bundler (test/helpers/rendererModule.js) and call them with
// hand-picked selections, valid and invalid; the frontmatter is read back with the same YAML reader main uses.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import * as YAML from 'yaml';
import type * as CatalogModule from '../../../src/app/settings/agentTools/agentToolCatalog.ts';
import type * as ToolsModule from '../../../src/app/settings/agentTools/agentToolsModel.ts';
import type * as SettingsModule from '../../../src/app/settings/agentsSettingsModel.ts';
import {
  PROJECT_AGENT_LIMITS,
  agentFieldProblems,
  claudeAgentMeta,
  claudeFrontmatter,
  codexAgentMeta,
  generateClaudeAgent,
  generateCodexAgent,
  readAgentSource,
  agentSourceText,
} from '#dist/shared/properties/projectAgents.js';

const loadRenderer: unknown = createRequire(import.meta.url)('../../helpers/rendererModule.js');
const isLoader = (value: unknown): value is (file: string) => unknown => typeof value === 'function';
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;
const isCatalog = (value: unknown): value is typeof CatalogModule => isRecord(value) && typeof value['serverChoices'] === 'function';
const isTools = (value: unknown): value is typeof ToolsModule => isRecord(value) && typeof value['customTool'] === 'function';
const isSettings = (value: unknown): value is typeof SettingsModule => isRecord(value) && typeof value['draftOfFields'] === 'function';

function load<T>(file: string, check: (value: unknown) => value is T): T {
  assert.ok(isLoader(loadRenderer), 'the renderer loader is a function');
  const loaded = loadRenderer(file);
  assert.ok(check(loaded), `${file} exports what this test calls`);
  return loaded;
}

const { KNOWN_TOOLS, TOOL_PRESETS, canonicalToolName, serverChoices, serverToolName, toolRisk } = load(
  'src/app/settings/agentTools/agentToolCatalog.ts',
  isCatalog,
);
const { customTool, pickerRows, presetState, rowToolName, togglePreset, toggleTool } = load('src/app/settings/agentTools/agentToolsModel.ts', isTools);
const { draftOfFields, fieldsOfDraft, newAgentDraft } = load('src/app/settings/agentsSettingsModel.ts', isSettings);

const words = (tool: { readonly name: string }): string => (tool.name === 'Read' ? 'read files' : '');
const preset = (id: string) => {
  const found = TOOL_PRESETS.find((each) => each.id === id);
  assert.ok(found, `the quick choice ${id} exists`);
  return found;
};

test('the catalogue names only tools Claude Code accepts, each once, every one savable', () => {
  const names = KNOWN_TOOLS.map((tool) => tool.name);
  assert.deepEqual(names, ['Read', 'Grep', 'Glob', 'Edit', 'Write', 'NotebookEdit', 'Bash', 'WebFetch', 'WebSearch', 'Agent']);
  assert.equal(new Set(names).size, names.length);
  for (const name of names) {
    assert.equal(customTool(name, []).ok, true, `${name} passes the typed-name check`);
  }
  assert.deepEqual(
    preset('commands').tools.filter((tool) => !names.includes(tool)),
    [],
    'quick choices only name catalogue tools',
  );
});

test('caution: tools that change files or run commands are marked, scoped rules carry their tool’s risk', () => {
  assert.equal(toolRisk('Read'), 'safe');
  assert.equal(toolRisk('Edit'), 'changes-files');
  assert.equal(toolRisk('Write'), 'changes-files');
  assert.equal(toolRisk('NotebookEdit'), 'changes-files');
  assert.equal(toolRisk('Bash'), 'runs-commands');
  assert.equal(toolRisk('Bash(git status:*)'), 'runs-commands');
  assert.equal(toolRisk('mcp__github__create_issue'), 'safe', 'an MCP tool is unknown to Stacki and wears no mark');
  assert.equal(toolRisk('Task'), 'safe');
});

test('quick choices: each adds what is missing, shows its state, and takes all its tools off when pressed while on', () => {
  assert.equal(presetState(preset('read-only'), []), 'off');
  const readOnly = togglePreset('read-only', []);
  assert.deepEqual(readOnly, ['Read', 'Grep', 'Glob']);
  assert.equal(presetState(preset('read-only'), readOnly), 'on');
  assert.equal(presetState(preset('edit'), readOnly), 'some');
  const edit = togglePreset('edit', readOnly);
  assert.deepEqual(edit, ['Read', 'Grep', 'Glob', 'Edit', 'Write'], 'only the missing tools are added, after the chosen ones');
  const commands = togglePreset('commands', ['mcp__github__*', 'Read']);
  assert.deepEqual(commands, ['mcp__github__*', 'Read', 'Grep', 'Glob', 'Edit', 'Write', 'Bash'], 'other choices are kept');
  assert.equal(presetState(preset('commands'), commands), 'on');
  assert.deepEqual(togglePreset('commands', commands), ['mcp__github__*'], 'pressed while on, it takes its set off and nothing else');
  assert.deepEqual(togglePreset('read-only', edit), ['Edit', 'Write']);
  const full = Array.from({ length: PROJECT_AGENT_LIMITS.toolsMax - 1 }, (_, index) => `mcp__s${index}__*`);
  assert.equal(togglePreset('commands', full).length, PROJECT_AGENT_LIMITS.toolsMax, 'a quick choice stops at the tool limit');
});

test('one tool toggles on and off; past the limit the selection stays as it was', () => {
  assert.deepEqual(toggleTool('Bash', ['Read']), ['Read', 'Bash']);
  assert.deepEqual(toggleTool('Read', ['Read', 'Bash']), ['Bash']);
  const full = Array.from({ length: PROJECT_AGENT_LIMITS.toolsMax }, (_, index) => `mcp__s${index}__*`);
  assert.equal(toggleTool('Read', full), full, 'the same list comes back, so the picker can tell and say why');
  assert.throws(() => toggleTool('Read, Write', []), /Assertion failed: toggleTool: only a writable name is toggled/);
});

test('a typed tool: the shapes a tool name or rule has are accepted, canonically spelled', () => {
  const accepted = (typed: string): string => {
    const result = customTool(typed, []);
    assert.ok(result.ok, `${typed} is accepted`);
    return result.name;
  };
  assert.equal(accepted('read'), 'Read', 'a known tool typed in another case takes its own spelling');
  assert.equal(accepted('  Grep  '), 'Grep', 'surrounding spaces are trimmed');
  assert.equal(accepted('mcp__github__create_issue'), 'mcp__github__create_issue');
  assert.equal(accepted('mcp__my-server__*'), 'mcp__my-server__*');
  assert.equal(accepted('Bash(git status:*)'), 'Bash(git status:*)');
  assert.equal(accepted('Read(./docs/**)'), 'Read(./docs/**)');
  assert.equal(accepted('Task'), 'Task', 'the old name of Agent is kept as typed');
  assert.equal(canonicalToolName('WEBFETCH'), 'WebFetch');
});

test('a typed tool: empty, malformed, injection-like, too long, duplicate and past the limit are refused with their reason', () => {
  const refused = (typed: string, selected: readonly string[] = []): string => {
    const result = customTool(typed, selected);
    assert.ok(!result.ok, `${JSON.stringify(typed)} is refused`);
    return result.problem;
  };
  assert.equal(refused(''), 'empty');
  assert.equal(refused('   '), 'empty');
  for (const malformed of [
    'Read, Write',
    'Read;rm -rf /',
    'Bash(rm -rf $HOME)',
    '"Read"',
    'Read\nmodel: opus',
    '---',
    'Bash()',
    'Bash( )',
    'Bash((git))',
    'Bash(git)extra',
    '*',
    'mcp__*',
    '9Read',
    '<script>',
    'Read`whoami`',
    'café',
  ]) {
    assert.equal(refused(malformed), 'format', `${JSON.stringify(malformed)} is not a tool name`);
  }
  assert.equal(refused(`mcp__${'a'.repeat(PROJECT_AGENT_LIMITS.toolCharsMax)}`), 'too-long');
  assert.equal(customTool(`T${'a'.repeat(PROJECT_AGENT_LIMITS.toolCharsMax - 1)}`, []).ok, true, 'exactly at the limit is accepted');
  assert.equal(refused('Read', ['Read']), 'duplicate');
  assert.equal(refused('read', ['Read']), 'duplicate', 'a duplicate in another case is the same tool');
  const full = Array.from({ length: PROJECT_AGENT_LIMITS.toolsMax }, (_, index) => `mcp__s${index}__*`);
  assert.equal(refused('Read', full), 'too-many');
});

test('every name the typed check accepts is one the save accepts', () => {
  for (const typed of ['Read', 'mcp__a__b', 'mcp__a-b__*', 'Bash(npm run build:*)', 'Edit(src/**/*.astro)']) {
    const result = customTool(typed, []);
    assert.ok(result.ok);
    const fields = fieldsOfDraft({ ...newAgentDraft({ role: 'r', steps: 's', output: 'o' }), name: 'checker', description: 'd', tools: [result.name] });
    assert.deepEqual(agentFieldProblems(fields, []), [], `${typed} saves`);
  }
});

test('menu rows: everything with nothing typed; matches and an add row with text; no add row for an exact match', () => {
  const servers = serverChoices(['github', 'my.server']);
  const empty = pickerRows('', servers, words);
  assert.deepEqual(
    empty.map((row) => row.kind),
    [...TOOL_PRESETS.map(() => 'preset'), ...KNOWN_TOOLS.map(() => 'tool'), 'server', 'server', 'add'],
  );
  assert.deepEqual(
    pickerRows('rea', servers, words).map((row) => rowToolName(row) ?? row.kind),
    ['Read', 'add'],
    'a match by name or by its words; quick choices hide while filtering',
  );
  assert.deepEqual(
    pickerRows('read', servers, words).map((row) => row.kind),
    ['tool'],
    'an exact tool name, in any case, needs no add row',
  );
  assert.deepEqual(
    pickerRows('git', servers, words).map((row) => rowToolName(row) ?? row.kind),
    ['mcp__github__*', 'add'],
  );
  const typed = pickerRows('Bash(git:*)', servers, words);
  assert.deepEqual(typed, [{ kind: 'add', typed: 'Bash(git:*)' }]);
});

test('connected servers: offered whole by Claude Code’s normalized name, sorted, deduplicated, bounded', () => {
  assert.equal(serverToolName('github'), 'mcp__github__*');
  assert.equal(serverToolName('my.server name'), 'mcp__my_server_name__*');
  assert.deepEqual(
    serverChoices(['zeta', 'alpha', 'a.b', 'a_b']).map((choice) => choice.name),
    ['mcp__a_b__*', 'mcp__alpha__*', 'mcp__zeta__*'],
    'two servers that normalize alike are offered once',
  );
  assert.throws(() => serverToolName(''), /Assertion failed: serverToolName: a server has a name/);
});

test('round trip: an existing agent’s tools, unknown ones included, become chips and are written back unchanged', () => {
  const stored = {
    version: 1,
    name: 'reviewer',
    description: 'Reviews a change.',
    instructions: 'Read the diff.\n',
    tools: ['Read', 'Task', 'mcp__github__get_issue', 'Bash(git diff:*)', 'LegacyTool'],
    models: {},
  };
  const path = '.stacki/agents/reviewer.json';
  const read = readAgentSource(JSON.stringify(stored), path);
  assert.ok(read.ok, 'the stored fields read');
  const draft = draftOfFields(read.value);
  assert.deepEqual(draft.tools, stored.tools, 'every tool is a chip, spelled as stored, in order');
  const written = fieldsOfDraft(draft);
  assert.deepEqual(written, read.value, 'the fields come back as they were read');
  assert.equal(agentSourceText(written), agentSourceText(read.value));
  const claude = claudeFrontmatter(generateClaudeAgent(written));
  assert.equal(claude.kind, 'yaml');
  if (claude.kind === 'yaml') {
    const frontmatter: unknown = YAML.parse(claude.yaml);
    const meta = claudeAgentMeta(frontmatter);
    assert.deepEqual(meta.tools, stored.tools, 'Claude reads the same tools from the file');
    assert.deepEqual(meta.problems, []);
  }
});

test('round trip: an agent with no tools stays without a tools line, meaning Claude’s defaults', () => {
  const draft = { ...newAgentDraft({ role: 'r', steps: 's', output: 'o' }), name: 'plain', description: 'Plain.' };
  assert.deepEqual(draft.tools, []);
  const fields = fieldsOfDraft(draft);
  assert.deepEqual(fields.tools, []);
  assert.doesNotMatch(generateClaudeAgent(fields), /^tools:/m);
});

test('Codex: the generated Codex file never carries the tools the picker chose', () => {
  const draft = { ...newAgentDraft({ role: 'r', steps: 's', output: 'o' }), name: 'runner', description: 'Runs.', tools: togglePreset('commands', []) };
  const fields = fieldsOfDraft(draft);
  assert.deepEqual(fields.tools, ['Read', 'Grep', 'Glob', 'Edit', 'Write', 'Bash']);
  // The generated marker comment names the Settings panel ("Edit both in Settings > Agents"), so only the keys are compared.
  const codex = generateCodexAgent(fields)
    .split('\n')
    .filter((line) => !line.startsWith('#'))
    .join('\n');
  for (const tool of fields.tools) {
    assert.doesNotMatch(codex, new RegExp(`\\b${tool}\\b`), `${tool} is not written for Codex`);
  }
  assert.doesNotMatch(codex, /tools/);
  assert.equal(codexAgentMeta(generateCodexAgent(fields)).tools, undefined, 'and Codex reads no tool list');
  assert.match(generateClaudeAgent(fields), /^tools: Read, Grep, Glob, Edit, Write, Bash$/m, 'Claude gets them all, comma-separated as before');
});
