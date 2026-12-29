// What the status line's menus share: the settings the agent offers for this chat (already holding
// the value each is set to, live or chosen before the chat started), and the plain lookups on them.
// Pure, so the menus' rows can be built and tested without a browser.
import { agentLabel, type AgentId } from '../../../../shared/properties/ai/agentIds';
import { AGENT_PRESENTATION } from '../../../../shared/properties/ai/agentPresentation';
import type { ChatId, ChatOption } from '../../../../shared/properties/ai/chatModel';

export interface ComposerSettings {
  readonly agent: AgentId;
  readonly chat: ChatId;
  /** The chat has a message: changing the provider then opens a new chat instead of replacing this one. */
  readonly started: boolean;
  /** A turn runs: settings apply to the next message, so the menus wait for the turn to end. */
  readonly running: boolean;
  /** Each option with `currentValue` set to what the chat uses (or will use when it starts). */
  readonly options: readonly ChatOption[];
  readonly pick: (optionId: string, value: string) => void;
  /** Forgets the settings remembered for this agent: its next new chats start from the agent's own. */
  readonly reset: () => void;
  /** Something is remembered for this agent, so "Reset to defaults" has something to do. */
  readonly canReset: boolean;
  /** Present when the agent's installed CLI is too old to list today's models: the menu offers to update it. */
  readonly cliUpdate?: { readonly version: string; readonly busy: boolean; readonly run: () => void };
  /** Each agent's state for the badge in the agent list; absent where nothing is known. */
  readonly agentBadges?: Readonly<Partial<Record<AgentId, 'ready' | 'sign-in' | 'not-installed' | 'installing'>>>;
}

/** The name of the agent's command-line tool, which is what an update replaces: Claude's has a name of its own. */
export function cliName(agent: AgentId): string {
  return agent === 'claude' ? 'Claude Code' : agentLabel(agent); // i18n-ignore: a product name.
}

export function optionById(options: readonly ChatOption[], optionId: string): ChatOption | undefined {
  return options.find((option) => option.id === optionId);
}

/**
 * The option the table names, or else the one the agent files under the same ACP category. Why the fallback: an
 * agent whose option ids are not recorded here (Antigravity documents only "Model" and "Thinking level") still gets
 * its model, effort and mode menus from the categories the protocol defines.
 */
function optionFor(options: readonly ChatOption[], optionId: string, category: ChatOption['category']): ChatOption | undefined {
  return optionById(options, optionId) ?? options.find((option) => option.category === category);
}

export function modelOption(settings: ComposerSettings): ChatOption | undefined {
  return optionFor(settings.options, AGENT_PRESENTATION[settings.agent].modelOptionId, 'model');
}

export function effortOption(settings: ComposerSettings): ChatOption | undefined {
  return optionFor(settings.options, AGENT_PRESENTATION[settings.agent].effort.optionId, 'thought_level');
}

export function modeOption(settings: ComposerSettings): ChatOption | undefined {
  return optionFor(settings.options, AGENT_PRESENTATION[settings.agent].modes.optionId, 'mode');
}

/** Codex keeps "plan" in a second option; undefined for an agent that has none, or when it does not offer it. */
export function planOption(settings: ComposerSettings): ChatOption | undefined {
  const optionId = AGENT_PRESENTATION[settings.agent].modes.planOptionId;
  return optionId === undefined ? undefined : optionById(settings.options, optionId);
}

/** The name the agent gives the option's current choice, or undefined when the value is not one of its choices. */
export function currentChoiceName(option: ChatOption | undefined): string | undefined {
  return option?.choices.find((choice) => choice.value === option.currentValue)?.name;
}

/** The ids of the options that hold the mode (Claude's mode, and Codex's plan switch beside it). */
export function modeOptionIds(agent: AgentId): readonly string[] {
  const modes = AGENT_PRESENTATION[agent].modes;
  return modes.planOptionId === undefined ? [modes.optionId] : [modes.optionId, modes.planOptionId];
}
