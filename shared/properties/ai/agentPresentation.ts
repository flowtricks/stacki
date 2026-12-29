// How the composer presents each agent's session settings: the order of modes,
// which one is "Recommended", which ones need a confirmation, the effort names
// and copy, which options are two-choice switches (Ultracode, Fast mode), and
// which agents can compact a conversation.
//
// Why a table here and not the protocol: ACP carries the choices an agent offers
// (ids, names, descriptions) but not the product decisions around them. Claude's
// "recommended effort" is computed inside the adapter and only sent to clients
// that declare JetBrains AIR capabilities, which Stacki does not (docs/contracts.md,
// "Protocol capabilities Stacki declares"); "Auto is recommended" and the order of
// the mode menu are not in the protocol at all. This file is the only place
// "Recommended" lives. Everything here is data keyed by the agent's own option
// and choice ids, so a choice the table does not know is shown in the adapter's
// order with the adapter's own name: a newer adapter degrades to plain rows, it
// never hides a choice.
import { assert } from '../../core/assert';
import { englishText, messageRef, type MessageKey } from '../i18n/messageRef';
import type { AgentId } from './agentIds';
import { AI_LIMITS } from './aiLimits';
import type { ChatOption } from './chatModel';

type Choice = ChatOption['choices'][number];

export interface ModePresentation {
  /** Choice ids in menu order; a choice not listed follows them in the adapter's order. */
  readonly order: readonly string[];
  /** The choice marked "Recommended". */
  readonly recommended: string | undefined;
  /** Choices that give the agent unrestricted access: choosing one asks for confirmation once. */
  readonly dangerous: readonly string[];
  /** The id of the option that holds the modes. */
  readonly optionId: string;
  /** Codex keeps "plan" in a second option (`collaboration_mode`), shown as one more row of the mode menu. */
  readonly planOptionId: string | undefined;
}

export interface EffortPresentation {
  readonly optionId: string;
  /** Choice ids in menu order. */
  readonly order: readonly string[];
  /** Choices left out of the menu (the adapter's "use my default"). */
  readonly hidden: readonly string[];
  /** Shorter names for the adapter's own ("xhigh" is "Extra"), as catalog keys: the table defines them, so they are translated. */
  readonly labels: Readonly<Record<string, MessageKey>>;
  readonly recommended: string | undefined;
  /** Choices that get an information icon, with what it says (catalog keys). */
  readonly info: Readonly<Record<string, MessageKey>>;
  readonly description: MessageKey;
}

export interface AgentPresentation {
  readonly modes: ModePresentation;
  readonly effort: EffortPresentation;
  /** The option that holds the models, and how many models the menu lists before "More models". */
  readonly modelOptionId: string;
  readonly modelsPrimaryMax: number;
  /** Options shown as a switch row when they offer "off" and one other choice, and as a submenu when they offer more. */
  readonly toggleOptionIds: readonly string[];
  /** Names for the switches, since the adapter's are terse ("Fast"), as catalog keys. */
  readonly toggleLabels: Readonly<Record<string, MessageKey>>;
  /** The agent has a compact command (Claude's `/compact`); Codex has none in its recorded commands. */
  readonly canCompact: boolean;
  /**
   * How comment pins reach the agent (commentPinBrief.ts). `subagents`: one message, one subagent per pin, which the
   * panel follows through each call's `parentToolUseId` (Claude). `single`: one message per pin, in turn, because the
   * panel cannot follow the agent's subagents: Codex reports one "Start subagent" call and forwards none of its work.
   */
  readonly pinSends: 'subagents' | 'single';
}

const EFFORT_DESCRIPTION = 'ai.effort.description';

export const AGENT_PRESENTATION: Readonly<Record<AgentId, AgentPresentation>> = {
  claude: {
    modes: {
      optionId: 'mode',
      order: ['auto', 'default', 'acceptEdits', 'plan', 'bypassPermissions'],
      recommended: 'auto',
      dangerous: ['bypassPermissions'],
      planOptionId: undefined,
    },
    effort: {
      optionId: 'effort',
      order: ['low', 'medium', 'high', 'xhigh', 'max'],
      hidden: ['default'],
      labels: { xhigh: 'ai.effort.extra' },
      recommended: 'medium',
      info: { max: 'ai.effort.info.max' },
      description: EFFORT_DESCRIPTION,
    },
    modelOptionId: 'model',
    modelsPrimaryMax: 4,
    toggleOptionIds: ['ultracode', 'fast'],
    toggleLabels: { ultracode: 'ai.toggle.ultracode', fast: 'ai.toggle.fastMode' },
    canCompact: true,
    pinSends: 'subagents',
  },
  codex: {
    modes: {
      optionId: 'mode',
      order: ['read-only', 'workspace-write', 'agent', 'agent-full-access'],
      recommended: undefined,
      dangerous: ['agent-full-access'],
      planOptionId: 'collaboration_mode',
    },
    effort: {
      optionId: 'reasoning_effort',
      order: ['low', 'medium', 'high', 'xhigh', 'max', 'ultra', 'persistent'],
      hidden: [],
      labels: { xhigh: 'ai.effort.extra' },
      recommended: 'medium',
      info: {
        max: 'ai.effort.info.max',
        ultra: 'ai.effort.info.ultra',
        persistent: 'ai.effort.info.persistent',
      },
      description: EFFORT_DESCRIPTION,
    },
    modelOptionId: 'model',
    modelsPrimaryMax: 4,
    toggleOptionIds: ['fast-mode'],
    toggleLabels: { 'fast-mode': 'ai.toggle.fastMode' },
    canCompact: false,
    pinSends: 'single',
  },
  // Gemini CLI 0.72.0 offers session modes (`default`, `autoEdit`, `yolo`, `plan`; packages/cli/src/acp/acpUtils.ts)
  // and session models; it has no effort setting over ACP, so no option carries the effort id and the menu is absent.
  gemini: {
    modes: {
      optionId: 'mode',
      order: ['default', 'autoEdit', 'plan', 'yolo'],
      recommended: undefined,
      dangerous: ['yolo'],
      planOptionId: undefined,
    },
    effort: {
      optionId: 'thought_level',
      order: [],
      hidden: [],
      labels: {},
      recommended: undefined,
      info: {},
      description: EFFORT_DESCRIPTION,
    },
    modelOptionId: 'model',
    modelsPrimaryMax: 4,
    toggleOptionIds: [],
    toggleLabels: {},
    canCompact: false,
    pinSends: 'single',
  },
  // Antigravity documents its pickers by name only ("Model", "Thinking level": Low, Medium, High, Extra, Max;
  // https://antigravity.google/docs/ide/extensions/acp/), not by id. The ids below are the protocol's usual ones; the
  // composer also finds each option by its ACP category (composerSettings.ts), so other ids still get their menus.
  antigravity: {
    modes: {
      optionId: 'mode',
      order: ['default', 'accept-edits', 'plan', 'auto'],
      recommended: undefined,
      dangerous: [],
      planOptionId: undefined,
    },
    effort: {
      optionId: 'thought_level',
      order: ['low', 'medium', 'high', 'extra', 'max'],
      hidden: [],
      labels: {},
      recommended: undefined,
      info: {},
      description: EFFORT_DESCRIPTION,
    },
    modelOptionId: 'model',
    modelsPrimaryMax: 4,
    toggleOptionIds: [],
    toggleLabels: {},
    canCompact: false,
    pinSends: 'single',
  },
  // OpenCode (packages/cli-rs/crates/acp/src/config_option.rs, v2.4.5) reports three config options: `mode` (its
  // agents: `build`, `plan`, and any the project defines), `model` and, for a model with variants, `effort` (the
  // model's variants plus `default`). It runs `/compact` as a built-in command (catalog.rs, BUILTIN_COMMANDS).
  opencode: {
    modes: {
      optionId: 'mode',
      order: ['build', 'plan'],
      recommended: undefined,
      dangerous: [],
      planOptionId: undefined,
    },
    effort: {
      optionId: 'effort',
      order: ['default', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'],
      hidden: [],
      labels: { xhigh: 'ai.effort.extra' },
      recommended: undefined,
      info: {},
      description: EFFORT_DESCRIPTION,
    },
    modelOptionId: 'model',
    modelsPrimaryMax: 4,
    toggleOptionIds: [],
    toggleLabels: {},
    canCompact: true,
    pinSends: 'single',
  },
};

/** The choices in the table's order; any the table does not name follow in the adapter's order. */
export function orderedChoices(order: readonly string[], choices: readonly Choice[]): readonly Choice[] {
  assert(choices.length <= AI_LIMITS.configChoicesMax, 'orderedChoices: the choices come from a parsed option');
  const listed = order.flatMap((value) => choices.filter((choice) => choice.value === value));
  const rest = choices.filter((choice) => !order.includes(choice.value));
  const ordered = [...listed, ...rest];
  assert(ordered.length === choices.length, 'orderedChoices: every choice is shown once');
  return ordered;
}

export function modeChoices(agent: AgentId, choices: readonly Choice[]): readonly Choice[] {
  return orderedChoices(AGENT_PRESENTATION[agent].modes.order, choices);
}

/** Whether choosing this mode gives the agent unrestricted access, so the person is asked first. */
export function isDangerousMode(agent: AgentId, mode: string): boolean {
  return AGENT_PRESENTATION[agent].modes.dangerous.includes(mode);
}

export function isRecommendedMode(agent: AgentId, mode: string): boolean {
  return AGENT_PRESENTATION[agent].modes.recommended === mode;
}

/** One effort row: `labelKey` is set when Stacki defines the name (translate it), absent when `label` is the adapter's own. */
export interface EffortRow {
  readonly value: string;
  readonly label: string;
  readonly labelKey: MessageKey | undefined;
  readonly choice: Choice;
}

/** The effort rows: the table's order, the hidden choice left out, each with the name the menu shows. */
export function effortRows(agent: AgentId, choices: readonly Choice[]): readonly EffortRow[] {
  const effort = AGENT_PRESENTATION[agent].effort;
  const rows = orderedChoices(effort.order, choices)
    .filter((choice) => !effort.hidden.includes(choice.value))
    .map((choice) => {
      // A name the table defines is Stacki's and has a catalog key; the adapter's own name is data and shows as sent.
      const labelKey = effort.labels[choice.value];
      return { value: choice.value, label: labelKey === undefined ? choice.name : englishText(messageRef(labelKey)), labelKey, choice };
    });
  assert(rows.length <= choices.length, 'effortRows: never more rows than choices');
  return rows;
}

export function isRecommendedEffort(agent: AgentId, value: string): boolean {
  return AGENT_PRESENTATION[agent].effort.recommended === value;
}

/** The first models are listed; the rest sit behind "More models". The split keeps the adapter's order. */
export function splitModels(agent: AgentId, choices: readonly Choice[]): { readonly primary: readonly Choice[]; readonly more: readonly Choice[] } {
  const primaryMax = AGENT_PRESENTATION[agent].modelsPrimaryMax;
  const split = { primary: choices.slice(0, primaryMax), more: choices.slice(primaryMax) };
  assert(split.primary.length + split.more.length === choices.length, 'splitModels: every model is in one list');
  return split;
}

/** A two-choice on/off option the menu shows as a switch row. */
export interface ToggleOption {
  readonly optionId: string;
  readonly label: string;
  /** Set when the table names the switch (translate it); absent when `label` is the adapter's own. */
  readonly labelKey: MessageKey | undefined;
  readonly on: boolean;
  /** The value to send to switch it on: "on", or the agent's own word for it (Codex's Fast mode is "fast"). */
  readonly onValue: string;
  readonly offValue: 'off';
}

/** An option the table lists as a switch that has more than one way of being on (Codex's Fast and Ultrafast). */
export interface LevelOption {
  readonly optionId: string;
  readonly label: string;
  /** Set when the table names the option (translate it); absent when `label` is the adapter's own. */
  readonly labelKey: MessageKey | undefined;
  readonly currentValue: string;
  /** Every choice in the adapter's order, "off" among them. */
  readonly choices: readonly Choice[];
}

/** The choices of a switch besides "off"; none when it cannot be switched off. */
function onChoices(option: ChatOption): readonly Choice[] {
  return option.choices.some((choice) => choice.value === 'off') ? option.choices.filter((choice) => choice.value !== 'off') : [];
}

/** The options the table lists as switches that offer more than on and off, in the table's order. */
export function levelOptions(agent: AgentId, options: readonly ChatOption[]): readonly LevelOption[] {
  const presentation = AGENT_PRESENTATION[agent];
  const levels = presentation.toggleOptionIds.flatMap((optionId): readonly LevelOption[] => {
    const option = options.find((candidate) => candidate.id === optionId);
    if (option === undefined || onChoices(option).length < 2) {
      return [];
    }
    const labelKey = presentation.toggleLabels[optionId];
    const label = labelKey === undefined ? option.name : englishText(messageRef(labelKey));
    return [{ optionId, label, labelKey, currentValue: option.currentValue, choices: option.choices }];
  });
  assert(levels.length <= presentation.toggleOptionIds.length, 'levelOptions: only the options the table names');
  return levels;
}

/** The options the agent offers that the table says are switches, in the table's order; one that is not "off" and one other choice is left out. */
export function toggleOptions(agent: AgentId, options: readonly ChatOption[]): readonly ToggleOption[] {
  const presentation = AGENT_PRESENTATION[agent];
  const toggles: ToggleOption[] = [];
  for (const optionId of presentation.toggleOptionIds) {
    const option = options.find((candidate) => candidate.id === optionId);
    if (option === undefined) {
      continue;
    }
    const on = onChoices(option);
    const onValue = on[0]?.value;
    if (on.length !== 1 || onValue === undefined) {
      continue;
    }
    const labelKey = presentation.toggleLabels[optionId];
    toggles.push({
      optionId,
      label: labelKey === undefined ? option.name : englishText(messageRef(labelKey)),
      labelKey,
      on: option.currentValue === onValue,
      onValue,
      offValue: 'off',
    });
  }
  assert(toggles.length <= presentation.toggleOptionIds.length, 'toggleOptions: only the switches the table names');
  return toggles;
}

/** How a "Send all" of comment pins reaches `agent`: one message with a subagent per pin, or one message per pin. */
export function pinSendMode(agent: AgentId): 'subagents' | 'single' {
  return AGENT_PRESENTATION[agent].pinSends;
}

export function canCompact(agent: AgentId): boolean {
  return AGENT_PRESENTATION[agent].canCompact;
}
