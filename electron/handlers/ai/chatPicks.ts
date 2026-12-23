// The settings a person picked in one chat, kept on its record so they outlive the agent's copy of the session.
//
// Why: an agent holds a picked setting in its adapter's memory, and a session is reopened more often than it looks:
// after an idle stop, an app restart, or a catch-up with work done elsewhere, which a message runs before it is sent.
// What a reopened session reports is not what was picked. Read in the shipped adapters (2026-12-23):
//
// - codex-acp 2.6.0 sends a picked model and effort to Codex only with the next prompt. Until then `session/resume`
//   and `session/load` report the last turn's, so "GPT 6, then 6.2 Sol, then a message" went out on GPT 6.
// - claude-agent-acp 0.105.0 takes the model from the person's `settings.model`, else from the last answer in the
//   transcript, and never restores the effort. A model that was already used in the chat can be lost too.
//
// So picks are kept for good, not only until a message has carried them. `used` says whether one has: it settles a
// chat that was continued elsewhere, where the turns made there are newer than a used pick and older than an unused one.
import { toRecord } from '../../../shared/core/record';
import type { ChatSetting } from '../../../shared/ipc/aiChat';
import { AI_LIMITS } from '../../../shared/properties/ai/aiLimits';
import type { AgentId } from '../../../shared/properties/ai/agentIds';
import { isDangerousMode } from '../../../shared/properties/ai/agentPresentation';
import type { ChatOption } from '../../../shared/properties/ai/chatModel';

export interface ChatPick extends ChatSetting {
  /** A message went out with this pick, so the session's own history holds it. */
  readonly used: boolean;
}

/** An unrestricted mode is never kept: a reopened session asks again rather than getting full access without a word. */
export function withoutDangerousModes<T extends ChatSetting>(agent: AgentId, settings: readonly T[], options: readonly ChatOption[]): readonly T[] {
  return settings.filter((setting) => {
    const isMode = setting.option === 'mode' || options.some((option) => option.id === setting.option && option.category === 'mode');
    return isMode ? !isDangerousMode(agent, setting.value) : true;
  });
}

/** `picks` holding what `options` show now: a new model can move the effort, and an agent leaves plan mode by itself. */
export function picksInStep(agent: AgentId, picks: readonly ChatPick[], options: readonly ChatOption[]): readonly ChatPick[] {
  const current = picks.map((pick) => {
    const shown = options.find((option) => option.id === pick.option);
    return shown === undefined ? pick : { ...pick, value: shown.currentValue };
  });
  return withoutDangerousModes(agent, current, options);
}

/** `picks` once the person chose `option` and the agent took it; `options` are the settings after the change. */
export function picksAfterPick(agent: AgentId, picks: readonly ChatPick[], option: string, options: readonly ChatOption[]): readonly ChatPick[] {
  const others = picks.filter((pick) => pick.option !== option);
  const shown = options.find((candidate) => candidate.id === option);
  const next = shown === undefined ? others : [...others, { option, value: shown.currentValue, used: false }];
  return picksInStep(agent, next.slice(-AI_LIMITS.configOptionsMax), options);
}

/** `picks` after a message was answered with the settings in `options`. */
export function picksAfterTurn(agent: AgentId, picks: readonly ChatPick[], options: readonly ChatOption[]): readonly ChatPick[] {
  return picksInStep(agent, picks, options).map((pick) => ({ ...pick, used: true }));
}

/** Stored picks. A damaged one is dropped: losing it only means the chat keeps the setting its session reports. */
export function parseChatPicks(input: unknown): readonly ChatPick[] {
  if (!Array.isArray(input)) {
    return [];
  }
  const entries: readonly unknown[] = input;
  return entries.slice(0, AI_LIMITS.configOptionsMax).flatMap((entry): readonly ChatPick[] => {
    const record = toRecord(entry);
    const option = record?.['option'];
    const value = record?.['value'];
    if (!isBoundedText(option) || !isBoundedText(value)) {
      return [];
    }
    return [{ option, value, used: record?.['used'] === true }];
  });
}

function isBoundedText(value: unknown): value is string {
  return typeof value === 'string' && value !== '' && value.length <= AI_LIMITS.idCharsMax;
}
