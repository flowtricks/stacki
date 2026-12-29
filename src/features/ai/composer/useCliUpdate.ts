// What the model menu offers when the agent's installed CLI is too old to list today's models: update it, and
// say how it went as a toast. When the update changed nothing (a copy Stacki cannot update safely, or one whose way of
// installing has no newer version yet), the toast links the agent's own guide.
import { AGENTS, type AgentId } from '../../../../shared/properties/ai/agentIds';
import { openExternalURL } from '../../../ipc/appBridge';
import type { Translator } from '../../../lib/i18n/localeContext';
import { useTranslate } from '../../../lib/i18n/useTranslate';
import { reportActionToast, reportErrorToast } from '../../../ui/errorNotices';
import { updateAgentCli, type AiState } from '../aiStore';
import { cliName, type ComposerSettings } from './composerSettings';

/** Where the agent says how to update it: Claude Code has a page for that; Codex says it on its install page. */
function updateGuideURL(agent: AgentId): string {
  return agent === 'claude' ? 'https://code.claude.com/docs/en/setup' : AGENTS[agent].installURL;
}

export function useCliUpdate(state: AiState, agent: AgentId): ComposerSettings['cliUpdate'] {
  const translate = useTranslate();
  const availability = state.agents.find((entry) => entry.agent === agent);
  const version = availability?.state === 'ready' ? availability.outdatedCli : undefined;
  if (version === undefined) {
    return undefined;
  }
  return { version, busy: state.updating.has(agent), run: () => runCliUpdate(agent, translate) };
}

/** Updates the agent's CLI and says how it went as a toast; also the action of a toast that offers the update. */
export function runCliUpdate(agent: AgentId, translate: Translator): void {
  void updateAgentCli(agent)
    .then((outcome) => {
      if (outcome === 'updated') {
        reportActionToast(translate('ai.composer.cli.updated', { agent: cliName(agent) }), 'success', []);
      } else if (outcome === 'outdated') {
        reportActionToast(translate('ai.composer.cli.stillOld', { agent: cliName(agent) }), 'warning', [
          { label: translate('ai.composer.cli.howTo'), run: () => openExternalURL(updateGuideURL(agent)) },
        ]);
      }
    })
    .catch((error: unknown) => reportErrorToast(String(error)));
}
