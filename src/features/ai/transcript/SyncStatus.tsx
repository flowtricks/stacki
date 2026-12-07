// The line under a chat whose session is being brought up to date with what was said outside Stacki (aiStore.ts
// `catchUpChat`): the four-dot loader and "Syncing with other apps", in the running line's place and look.
// It shows only once a catch-up has run past a short wait, and never under a running turn, whose own line says what
// is happening.
import type { ChatId } from '../../../../shared/properties/ai/chatModel';
import { useTranslate } from '../../../lib/i18n/useTranslate';
import { LoaderDots } from '../../../ui/LoaderDots';
import { useAiState } from '../aiStore';
import type { ChatView } from '../chatReducer';

export function SyncStatus({ chatId, view }: { readonly chatId: ChatId; readonly view: ChatView }) {
  const translate = useTranslate();
  const syncing = useAiState().syncing.has(chatId);
  if (!syncing) {
    return undefined;
  }
  if (view.running !== undefined) {
    return undefined;
  }
  return (
    <div className="ai-turn-status">
      <LoaderDots dotPx={4} />
      <span className="ai-turn-label" role="status">
        {translate('ai.status.syncing')}
      </span>
    </div>
  );
}
