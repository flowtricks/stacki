// Silencing a warning, in plain words (docs/audits.md, "Silencing"): how far it reaches (just this spot, this whole
// file, or this rule everywhere), an optional reason, and what will be written, then Silence. One dialog for Stacki's
// own checks and for the project's tools: the caller names each choice and says whether it can be had, and draws what
// it would write (a tool's comment as a highlighted diff; nothing for Stacki's own list). A choice that cannot be had
// stays in place, dimmed, with why in its tooltip, so the person sees what exists and why it is not offered here.
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { assert } from '../../../shared/core/assert';
import { useTranslate } from '../../lib/i18n/useTranslate';
import { CheckIcon } from '../../ui/Icons';
import Popup from '../../ui/Popup';

export const SILENCE_SCOPES = ['spot', 'file', 'everywhere'] as const;
export type SilenceScope = (typeof SILENCE_SCOPES)[number];

export interface SilenceChoice {
  readonly scope: SilenceScope;
  readonly label: string;
  /** One line on what it does and where it is written. */
  readonly hint: string;
  /** Why it cannot be had here; undefined when it can. */
  readonly unavailable: string | undefined;
  /** Whether a reason is written with it: a config's rule entry has nowhere to keep one. */
  readonly reason: 'kept' | 'not-kept';
}

export interface SilenceDialogProps {
  /** The warning, as its row names it. */
  readonly subject: string;
  /** Where it is: `Video.astro:12`, or a page. */
  readonly place: string | undefined;
  readonly choices: readonly SilenceChoice[];
  /** Told each time the choice or the reason changes, so the caller can prepare what it would write. */
  readonly onChoice?: (scope: SilenceScope, reason: string | undefined) => void;
  /** What the chosen scope would write, drawn under the choices; undefined draws nothing. */
  readonly preview?: (scope: SilenceScope, reason: string | undefined) => ReactNode;
  /** Writes the silence; true once written, and the dialog closes. A failure is the caller's toast. */
  readonly onSilence: (scope: SilenceScope, reason: string | undefined) => Promise<boolean>;
  readonly onClose: () => void;
  /** The longest reason the place it is kept takes (Stacki's own list); undefined: any length. */
  readonly reasonCharsMax?: number;
}

export function SilenceDialog(props: SilenceDialogProps) {
  const translate = useTranslate();
  const available = props.choices.filter((choice) => choice.unavailable === undefined);
  const [picked, setPicked] = useState<SilenceScope | undefined>(undefined);
  // The first choice that can be had, until the person picks; a pick that becomes unavailable falls back the same way.
  const scope = available.some((choice) => choice.scope === picked) ? picked : available[0]?.scope;
  const [reasonText, setReasonText] = useState('');
  const [busy, setBusy] = useState(false);
  const chosen = props.choices.find((choice) => choice.scope === scope);
  const reason = chosen?.reason === 'kept' && reasonText.trim().length > 0 ? reasonText.trim() : undefined;
  const mainRef = useRef<HTMLButtonElement>(null);
  const onChoice = props.onChoice;
  useEffect(() => {
    if (scope !== undefined) {
      onChoice?.(scope, reason);
    }
  }, [onChoice, scope, reason]);
  useEffect(() => {
    const frame = requestAnimationFrame(() => mainRef.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, []);
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    const step = event.key === 'ArrowDown' || event.key === 'ArrowRight' ? 1 : event.key === 'ArrowUp' || event.key === 'ArrowLeft' ? -1 : 0;
    if (step === 0 || available.length === 0) {
      return;
    }
    event.preventDefault();
    const at = available.findIndex((choice) => choice.scope === scope);
    const next = available[(at + step + available.length) % available.length];
    if (next !== undefined) {
      setPicked(next.scope);
      event.currentTarget.querySelector<HTMLElement>(`[data-scope="${next.scope}"]`)?.focus();
    }
  };
  return (
    <Popup className="modal silence-dialog" label={translate('auditsUi.silence.title')} onClose={props.onClose}>
      {({ close, finish }) => (
        <>
          <div className="modal-header">{translate('auditsUi.silence.title')}</div>
          <div className="modal-body silence-body">
            <div className="silence-subject">
              <span className="silence-subject-name" data-tooltip={props.subject}>
                {props.subject}
              </span>
              {props.place !== undefined && (
                <span className="silence-subject-place" data-tooltip={props.place}>
                  {props.place}
                </span>
              )}
            </div>
            <div className="silence-choices" role="radiogroup" aria-label={translate('auditsUi.silence.scopeLabel')} onKeyDown={onKeyDown}>
              {props.choices.map((choice) => (
                <ChoiceRow key={choice.scope} choice={choice} selected={choice.scope === scope} onPick={() => setPicked(choice.scope)} />
              ))}
            </div>
            {chosen?.reason === 'kept' ? (
              <label className="lint-form-field silence-reason">
                <span className="lint-form-label">{translate('auditsUi.silence.reason')}</span>
                <input
                  value={reasonText}
                  placeholder={translate('auditsUi.silence.reasonPlaceholder')}
                  maxLength={props.reasonCharsMax}
                  onChange={(event) => setReasonText(event.currentTarget.value)}
                  onKeyDown={(event) => event.stopPropagation()}
                />
              </label>
            ) : (
              chosen !== undefined && <p className="lint-plan-summary">{translate('auditsUi.silence.noReason')}</p>
            )}
            {scope !== undefined && props.preview?.(scope, reason)}
          </div>
          <div className="modal-footer">
            <button onClick={close}>{translate('ui.cancel')}</button>
            <button
              ref={mainRef}
              className="primary"
              disabled={scope === undefined || busy}
              onClick={() => {
                assert(scope !== undefined, 'SilenceDialog: Silence is offered only with a choice');
                setBusy(true);
                void props.onSilence(scope, reason).then((written) => {
                  setBusy(false);
                  if (written) {
                    finish(props.onClose);
                  }
                });
              }}
            >
              {translate('auditsUi.silence.apply')}
            </button>
          </div>
        </>
      )}
    </Popup>
  );
}

function ChoiceRow(props: { readonly choice: SilenceChoice; readonly selected: boolean; readonly onPick: () => void }) {
  const { choice } = props;
  const disabled = choice.unavailable !== undefined;
  return (
    <button
      type="button"
      role="radio"
      className="silence-choice"
      data-scope={choice.scope}
      data-selected={props.selected}
      aria-checked={props.selected}
      aria-disabled={disabled}
      tabIndex={props.selected ? 0 : -1}
      data-tooltip={choice.unavailable}
      onClick={disabled ? undefined : props.onPick}
    >
      <span className="silence-choice-text">
        <span className="silence-choice-label">{choice.label}</span>
        <span className="silence-choice-detail">{choice.unavailable ?? choice.hint}</span>
      </span>
      <span className="silence-choice-check" aria-hidden="true">
        {props.selected && <CheckIcon size={12} />}
      </span>
    </button>
  );
}
