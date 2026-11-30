// Settings > AI > "Claude billing": the one place a person chooses to pay per use with their own Anthropic API key.
//
// The default is the subscription and it stays the default: choosing "API key" does nothing until the person has typed
// their key AND pressed the confirmation dialog's own button, which says in plain words that every message is billed per
// token to their API account. Cancelling anywhere leaves everything as it was and keeps nothing (the typed key is only in
// this component's state, and is dropped with the dialog). Switching back is one choice in the same dropdown, and "Remove
// key" forgets the key altogether. Words for every outcome are toasts, never lines added to the page.
//
// The main process is the authority (handlers/ai/claudeBillingStore.ts): it refuses an `enable` that lacks the
// acknowledgement this button sends, and it keeps the key sealed. The renderer never reads the key back.
import { useState } from 'react';
import { parseClaudeApiKey, CLAUDE_API_KEY_LIMITS } from '../../../shared/properties/ai/claudeApiKey';
import { useTranslate } from '../../lib/i18n/useTranslate';
import { confirmDialog } from '../../ui/ConfirmDialog';
import Dropdown, { type DropdownOption } from '../../ui/Dropdown';
import { reportActionToast, reportErrorToast } from '../../ui/errorNotices';
import Popup from '../../ui/Popup';
import { billingFailureKey, enableClaudeBilling, removeClaudeKey, switchToSubscription, useClaudeBilling } from './claudeBilling';

type Choice = 'subscription' | 'api-key';

export function ClaudeBillingSetting({ ariaLabel }: { readonly ariaLabel: string }) {
  const translate = useTranslate();
  const state = useClaudeBilling();
  const [entering, setEntering] = useState(false);
  const options: readonly DropdownOption<Choice>[] = [
    { value: 'subscription', label: translate('ai.apiBilling.option.subscription') },
    { value: 'api-key', label: translate('ai.apiBilling.option.apiKey') },
  ];
  const value: Choice = state.kind === 'api-key' ? 'api-key' : 'subscription';

  const refuse = (failure: Parameters<typeof billingFailureKey>[0]): void => {
    reportErrorToast(translate(billingFailureKey(failure)));
  };

  // The confirmation: what it costs, in plain words, with a Cancel and a button that names the action.
  const confirmed = async (): Promise<boolean> => {
    const answer = await confirmDialog({
      title: translate('ai.apiBilling.confirm.title'),
      body: translate('ai.apiBilling.confirm.body'),
      confirmLabel: translate('ai.apiBilling.confirm.action'),
      cancelLabel: translate('ui.cancel'),
      danger: true,
    });
    return answer === true;
  };

  const enable = async (key: string | undefined): Promise<void> => {
    if (!(await confirmed())) {
      return;
    }
    const outcome = await enableClaudeBilling(key);
    if (outcome.kind === 'refused') {
      refuse(outcome.failure);
    }
  };

  const choose = async (picked: Choice): Promise<void> => {
    if (picked === 'subscription') {
      const outcome = await switchToSubscription();
      if (outcome.kind === 'refused') {
        refuse(outcome.failure);
      }
      return;
    }
    if (state.kind === 'subscription' && state.key === 'saved') {
      await enable(undefined);
    } else {
      setEntering(true);
    }
  };

  const remove = async (): Promise<void> => {
    const answer = await confirmDialog({
      title: translate('ai.apiBilling.removeKey.title'),
      body: translate('ai.apiBilling.removeKey.body'),
      confirmLabel: translate('ai.apiBilling.removeKey'),
      cancelLabel: translate('ui.cancel'),
      danger: true,
    });
    if (answer !== true) {
      return;
    }
    const outcome = await removeClaudeKey();
    if (outcome.kind === 'refused') {
      refuse(outcome.failure);
    } else if (outcome.kind === 'changed') {
      reportActionToast(translate('ai.apiBilling.switchedBack'), 'success', []);
    }
  };

  const keyKept = state.kind === 'api-key' || (state.kind === 'subscription' && state.key === 'saved');
  return (
    <div className="ai-billing-setting">
      <Dropdown
        ariaLabel={ariaLabel}
        value={value}
        options={options}
        menuWidthMin={200}
        disabled={state.kind === 'unavailable'}
        onChange={(picked) => void choose(picked)}
      />
      {keyKept && (
        <button type="button" onClick={() => void remove()}>
          {translate('ai.apiBilling.removeKey')}
        </button>
      )}
      {entering && (
        <KeyDialog
          onCancel={() => setEntering(false)}
          onKey={(key) => {
            setEntering(false);
            void enable(key);
          }}
        />
      )}
    </div>
  );
}

/** The masked field for the person's own key. A key that is not shaped like one is refused here, before anything is asked of the main process. */
function KeyDialog({ onCancel, onKey }: { readonly onCancel: () => void; readonly onKey: (key: string) => void }) {
  const translate = useTranslate();
  const [typed, setTyped] = useState('');
  const submit = (finish: (action: () => void) => void): void => {
    const parsed = parseClaudeApiKey(typed);
    if (!parsed.ok) {
      reportErrorToast(translate(billingFailureKey('bad-key')));
      return;
    }
    // The typed text is dropped with this dialog; only the validated key goes on to the confirmation.
    finish(() => onKey(parsed.value));
  };
  return (
    <Popup className="modal confirm-dialog" role="dialog" label={translate('ai.apiBilling.key.title')} onClose={onCancel}>
      {({ close, finish }) => (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            submit(finish);
          }}
        >
          <div className="modal-header">{translate('ai.apiBilling.key.title')}</div>
          <div className="modal-body confirm-body">
            <p>{translate('ai.apiBilling.key.body')}</p>
            <input
              type="password"
              className="ai-billing-key"
              aria-label={translate('ai.apiBilling.key.label')}
              placeholder={translate('ai.apiBilling.key.placeholder')}
              autoComplete="off"
              spellCheck={false}
              autoFocus
              maxLength={CLAUDE_API_KEY_LIMITS.charsMax}
              value={typed}
              onChange={(event) => setTyped(event.target.value)}
            />
          </div>
          <div className="modal-footer">
            <button type="button" onClick={close}>
              {translate('ui.cancel')}
            </button>
            <button type="submit" className="primary" disabled={typed.trim() === ''}>
              {translate('ui.continue')}
            </button>
          </div>
        </form>
      )}
    </Popup>
  );
}
