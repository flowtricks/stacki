// Rename an uploaded font: the new name, then Review changes. Online fonts keep the provider's name, so they
// never reach here.
import { useState } from 'react';
import { isFamilyName } from '../../../shared/properties/fonts/fontNames';
import { useTranslate } from '../../lib/i18n/useTranslate';
import Popup from '../../ui/Popup';
import TipAnchor from '../../ui/TipAnchor';

export function RenameDialog({
  family,
  onClose,
  onReview,
}: {
  readonly family: string;
  readonly onClose: () => void;
  readonly onReview: (name: string) => void;
}) {
  const translate = useTranslate();
  const [name, setName] = useState(family);
  const valid = isFamilyName(name) && name !== family;
  return (
    <Popup className="modal fonts-dialog fonts-dialog-small" role="dialog" label={translate('fonts.rename.title')} onClose={onClose}>
      {({ close }) => (
        <>
          <div className="modal-header">{translate('fonts.rename.title')}</div>
          <div className="modal-body fonts-dialog-body">
            <label className="fonts-field">
              <span className="fonts-label">{translate('fonts.setup.family')}</span>
              <input type="text" value={name} maxLength={100} onChange={(event) => setName(event.target.value)} />
            </label>
          </div>
          <div className="modal-footer">
            <button type="button" onClick={close}>
              {translate('fonts.cancel')}
            </button>
            <TipAnchor text={valid || name === family ? undefined : translate('fonts.draft.family')}>
              <button
                type="button"
                className="primary"
                disabled={!valid}
                onClick={() => {
                  onReview(name);
                  close();
                }}
              >
                {translate('fonts.addDialog.review')}
              </button>
            </TipAnchor>
          </div>
        </>
      )}
    </Popup>
  );
}
