// Where each agent's command-line tool looks for skills (`<name>/SKILL.md` folders), and which agents a
// skill's display path belongs to. One list for the main process, which reads the folders
// (electron/handlers/ai/mentionIndex.ts), and the renderer, which keeps only the active agent's skills
// in the `/` menu (src/features/ai/composer/slashRows.ts), so the two can never disagree about a folder.
//
// `AGENT_SKILL_FOLDERS` is a record over every `AgentId`, so adding an agent without its folders is a
// compile error; each agent names at least one project folder, the first being the one the `/` menu's
// empty state suggests. A folder may be shared by several agents (`.agents/skills` is the cross-tool
// convention), so `SKILL_PLACES` lists each folder once with every agent that reads it: a skill there
// is read once and offered to each of them.
//
// Sources, checked 2026-12-08:
// - Claude Code: `.claude/skills` in the project and the home folder.
// - Codex: `.agents/skills` and `.codex/skills`, in the project and the home folder. Not rechecked against
//   every installed Codex; a folder that does not exist is simply skipped.
// - Gemini CLI (https://geminicli.com/docs/cli/skills/): `.gemini/skills` and its alias `.agents/skills`,
//   in the workspace and the home folder; `.agents/skills` wins over `.gemini/skills`.
// - Antigravity (https://antigravity.google/docs/skills): `.agents/skills` in the workspace (`.agent/skills`
//   is the legacy name); `~/.gemini/config/skills`, `~/.gemini/antigravity-cli/skills`, `~/.gemini/skills`
//   and the legacy `~/.gemini/antigravity/skills` globally. Plugin skills (`~/.gemini/config/plugins/<plugin>/skills`)
//   are one folder deeper per plugin and are not listed.
// - OpenCode (https://opencode.ai/docs/skills/): `.opencode/skills`, `.claude/skills` and `.agents/skills` in
//   the project; `~/.config/opencode/skills`, `~/.claude/skills` and `~/.agents/skills` globally.
import { assert } from '../../core/assert';
import { AGENT_IDS, type AgentId } from './agentIds';
import type { SkillSource } from './mentions';

/** An agent's skill folders, relative to the project and to the home folder, most preferred first. */
export interface AgentSkillFolders {
  /** Never empty: the first is the folder the `/` menu suggests for a new skill. */
  readonly project: readonly [string, ...string[]];
  readonly home: readonly string[];
}

export const AGENT_SKILL_FOLDERS = {
  claude: { project: ['.claude/skills'], home: ['.claude/skills'] },
  codex: { project: ['.agents/skills', '.codex/skills'], home: ['.codex/skills', '.agents/skills'] },
  gemini: { project: ['.agents/skills', '.gemini/skills'], home: ['.agents/skills', '.gemini/skills'] },
  antigravity: {
    project: ['.agents/skills', '.agent/skills'],
    home: ['.gemini/config/skills', '.gemini/antigravity-cli/skills', '.gemini/skills', '.gemini/antigravity/skills'],
  },
  opencode: { project: ['.opencode/skills', '.claude/skills', '.agents/skills'], home: ['.config/opencode/skills', '.claude/skills', '.agents/skills'] },
} as const satisfies Readonly<Record<AgentId, AgentSkillFolders>>;

/**
 * How the person invokes a skill by hand in each agent. `slash`: the skill is a slash command, so `/name` runs it
 * (Claude Code; Codex; Antigravity, whose CLI makes each skill a command). `words`: the agent loads skills through
 * its own tool and has no slash command for one (Gemini CLI's `activate_skill`, OpenCode's `skill` tool), so the
 * message asks for the skill by name and links its SKILL.md.
 */
export const SKILL_INVOCATION = {
  claude: 'slash',
  codex: 'slash',
  gemini: 'words',
  antigravity: 'slash',
  opencode: 'words',
} as const satisfies Readonly<Record<AgentId, 'slash' | 'words'>>;

export interface SkillPlace {
  /** The folder the place is relative to: the open project, or the person's home folder. */
  readonly base: 'project' | 'home';
  /** The place, relative to its base, with forward slashes. */
  readonly folder: string;
  readonly source: SkillSource;
  /** Every agent that reads this folder, never empty. */
  readonly agents: readonly AgentId[];
}

/** Every folder once, the project's before the home folder's, each with the agents that read it. */
export const SKILL_PLACES: readonly SkillPlace[] = skillPlacesOf(AGENT_SKILL_FOLDERS);

/** The places of `folders`: one per base and folder, in first-mention order, project places first. */
export function skillPlacesOf(folders: Readonly<Record<AgentId, AgentSkillFolders>>): readonly SkillPlace[] {
  const places: SkillPlace[] = [];
  for (const base of ['project', 'home'] as const) {
    const agentsByFolder = new Map<string, AgentId[]>();
    for (const agent of AGENT_IDS) {
      for (const folder of folders[agent][base]) {
        assert(folder.length > 0, 'skillPlacesOf: a folder is named');
        assert(!folder.startsWith('/'), 'skillPlacesOf: a folder is relative');
        assert(!folder.endsWith('/'), 'skillPlacesOf: no trailing slash');
        const agents = agentsByFolder.get(folder) ?? [];
        if (!agents.includes(agent)) {
          agents.push(agent);
        }
        agentsByFolder.set(folder, agents);
      }
    }
    for (const [folder, agents] of agentsByFolder) {
      places.push({ base, folder, source: base === 'project' ? 'project' : 'user', agents });
    }
  }
  assert(
    places.every((place) => place.agents.length > 0),
    'skillPlacesOf: every place has an agent',
  );
  return places;
}

/** How a place begins a skill's display path: project-relative, or `~/` for the home folder. */
export function skillPlacePrefix(place: Pick<SkillPlace, 'base' | 'folder'>): string {
  const prefix = place.base === 'project' ? place.folder : `~/${place.folder}`;
  assert(!prefix.endsWith('/'), 'skillPlacePrefix: no trailing slash');
  return prefix;
}

/** The folder the `/` menu suggests for `agent`'s project skills. */
export function projectSkillFolderOf(agent: AgentId): string {
  const folders: AgentSkillFolders = AGENT_SKILL_FOLDERS[agent];
  return skillPlacePrefix({ base: 'project', folder: folders.project[0] });
}

/**
 * The agents whose place a skill's display path (`.claude/skills/x/SKILL.md`) is directly in, or none. The skill's
 * folder must sit right inside the place, so `~/.gemini/skills` never claims a skill of `~/.gemini/config/skills`.
 */
export function skillAgentsOf(displayPath: string): readonly AgentId[] {
  const place = SKILL_PLACES.find((candidate) => {
    const prefix = `${skillPlacePrefix(candidate)}/`;
    if (displayPath.startsWith(prefix)) {
      return displayPath.slice(prefix.length).split('/').length === 2;
    }
    return false;
  });
  return place?.agents ?? [];
}
