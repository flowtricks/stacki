// i18n-ignore-file: product names are not translated, and `signInHint` is unused by the interface (the sign-in card words its own steps).
// The coding agents the AI chat panel drives, by the person's own sign-in.
// Stacki never shows a login form and never reads a token: the agent's own
// command-line tool owns the sign-in, run in Stacki's terminal (`signInCommand`).
// The UI names each agent by its product ("Claude", not "Claude Code").
import { assert } from '../../core/assert';

export const AGENT_IDS = ['claude', 'codex', 'gemini', 'antigravity', 'opencode'] as const;
export type AgentId = (typeof AGENT_IDS)[number];

export interface AgentDescription {
  readonly id: AgentId;
  /** The name the panel shows. */
  readonly label: string;
  /** The command-line tool the adapter runs, found on the person's PATH. */
  readonly cli: string;
  /** What the terminal runs so the person can sign in themselves. */
  readonly signInCommand: string;
  /** What to type once it starts, when the command does not sign in by itself. */
  readonly signInHint: string;
  /** Where the tool is installed from, for the "not installed" state. */
  readonly installURL: string;
  /**
   * What "Sign out" in the account menu can undo. `every-source`: the CLI signs out of any way it signed in (Codex).
   * `account-only`: only a sign-in to an account; a key or token set on the computer is not the CLI's to remove
   * (Claude, Gemini). `none`: the CLI has no sign-out Stacki runs for the person (Antigravity's `/logout` is on its own
   * screen; OpenCode's `opencode auth logout` asks which provider in its own prompt, and a key set on the computer is
   * not the CLI's to remove).
   */
  readonly signOut: 'every-source' | 'account-only' | 'none';
  /**
   * Where the person signs in. `panel`: the sign-in card runs the CLI's sign-in for them and shows its page.
   * `terminal`: the CLI's sign-in asks questions only its own prompt may take (OpenCode asks which provider, and may
   * ask for that provider's key, which Stacki must never take), so the card opens Stacki's terminal on
   * `signInCommand` and then checks again.
   */
  readonly signInPlace: 'panel' | 'terminal';
}

export const AGENTS: Readonly<Record<AgentId, AgentDescription>> = {
  claude: {
    id: 'claude',
    label: 'Claude',
    cli: 'claude',
    signInCommand: 'claude',
    signInHint: 'Type /login, then follow the steps.',
    installURL: 'https://claude.com/product/claude-code',
    signOut: 'account-only',
    signInPlace: 'panel',
  },
  codex: {
    id: 'codex',
    label: 'Codex',
    cli: 'codex',
    signInCommand: 'codex login',
    signInHint: 'Follow the steps in your browser.',
    installURL: 'https://developers.openai.com/codex/cli',
    signOut: 'every-source',
    signInPlace: 'panel',
  },
  // Gemini CLI signs in from its own screen (`/auth`); it has no sign-in subcommand. Since 2026-06-18 it serves
  // Gemini Code Assist Standard and Enterprise, and paid Gemini or Vertex keys; personal Google accounts use Antigravity.
  gemini: {
    id: 'gemini',
    label: 'Gemini',
    cli: 'gemini',
    signInCommand: 'gemini',
    signInHint: 'Type /auth, then follow the steps.',
    installURL: 'https://geminicli.com',
    signOut: 'account-only',
    signInPlace: 'panel',
  },
  // Antigravity CLI (`agy`) signs in on its first run; its credentials live in the system keychain.
  antigravity: {
    id: 'antigravity',
    label: 'Antigravity',
    cli: 'agy',
    signInCommand: 'agy',
    signInHint: 'Follow the steps in your browser.',
    installURL: 'https://antigravity.google/docs/getting-started',
    signOut: 'none',
    signInPlace: 'panel',
  },
  // OpenCode (https://opencode.ai/docs/) signs in per model provider with `opencode auth login`, in its own prompt:
  // it asks which provider, then opens that provider's page or reads a key the person types into OpenCode itself.
  // The credentials stay in OpenCode's own data folder; Stacki never sees them.
  opencode: {
    id: 'opencode',
    label: 'OpenCode',
    cli: 'opencode',
    signInCommand: 'opencode auth login',
    signInHint: 'Pick a provider, then follow the steps.',
    installURL: 'https://opencode.ai/docs/',
    signOut: 'none',
    signInPlace: 'terminal',
  },
};

/**
 * The agents whose project agent definitions (subagents) Stacki reads and writes (projectAgents.ts): each keeps
 * them in its own folder and format. Gemini, Antigravity and OpenCode are not here: their definitions are not modelled yet,
 * so the Agents settings neither lists nor generates them, and a chat on them runs without a chosen agent.
 */
export const DEFINITION_PROVIDERS = ['claude', 'codex'] as const satisfies readonly AgentId[];
export type DefinitionProvider = (typeof DEFINITION_PROVIDERS)[number];

export function parseDefinitionProvider(input: unknown): DefinitionProvider {
  const found = DEFINITION_PROVIDERS.find((id) => id === input);
  if (found === undefined) {
    throw new Error('DefinitionProvider: unknown provider');
  }
  return found;
}

/** Whether an agent has definitions Stacki models, narrowing it to that provider. */
export function isDefinitionProvider(agent: AgentId): agent is DefinitionProvider {
  return DEFINITION_PROVIDERS.some((id) => id === agent);
}

export function parseAgentId(input: unknown): AgentId {
  const found = AGENT_IDS.find((id) => id === input);
  if (found === undefined) {
    throw new Error('AgentId: unknown agent');
  }
  assert(AGENTS[found].id === found, 'AgentId: every id has its description');
  return found;
}

export function agentLabel(id: AgentId): string {
  const label = AGENTS[id].label;
  assert(label.length > 0, 'agentLabel: every agent has a label');
  assert(!label.endsWith(' Code'), 'agentLabel: the panel names the product ("Claude"), not the CLI');
  return label;
}
