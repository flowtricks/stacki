// The footer of the Add source dialog, drawn by each kind's step with its own primary button: Cancel and the
// primary sit where every step puts them. The shell says what Cancel does through context, so a step needs to know
// only its own button. The primary is the app's blue button, which stays blue on hover and press.
import { createContext, useContext } from 'react';
import { useTranslate } from '../../../../lib/i18n/useTranslate';

export interface StepPrimary {
  readonly label: string;
  readonly disabled: boolean;
  readonly onClick: () => void;
}

/** What Cancel does in the dialog that draws the step; undefined outside one (a step's own tests). */
export const StepCancelContext = createContext<(() => void) | undefined>(undefined);

export function StepFooter(props: { readonly primary: StepPrimary }) {
  const translate = useTranslate();
  const cancel = useContext(StepCancelContext);
  return (
    <div className="modal-footer">
      {cancel !== undefined && (
        <button type="button" onClick={cancel}>
          {translate('ui.cancel')}
        </button>
      )}
      <button type="button" className="primary" disabled={props.primary.disabled} onClick={props.primary.onClick}>
        {props.primary.label}
      </button>
    </div>
  );
}
