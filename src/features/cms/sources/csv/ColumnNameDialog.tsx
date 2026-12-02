// Naming a CSV source's column: a new one (its name and field type) or a rename. The app's own dialog, never the
// operating system's prompt. Enter saves; an empty name keeps Save off; the host's refusal (a name another column
// already has) comes back as a toast and the dialog stays open with the name typed.
import { useState } from 'react';
import { CSV_SOURCE_LIMITS } from '../../../../../shared/properties/cmsSources/csvSourceContract';
import type { CsvFieldType } from '../../../../../shared/properties/cmsSources/csvFields';
import { useTranslate } from '../../../../lib/i18n/useTranslate';
import Dropdown from '../../../../ui/Dropdown';
import Popup from '../../../../ui/Popup';
import { fieldTypeOptions } from './csvLabels';

export type ColumnNaming = { readonly kind: 'new' } | { readonly kind: 'rename'; readonly name: string };

export function ColumnNameDialog(props: {
  readonly naming: ColumnNaming;
  readonly onSave: (name: string, type: CsvFieldType) => Promise<boolean>;
  readonly onClose: () => void;
}) {
  const translate = useTranslate();
  const [name, setName] = useState(props.naming.kind === 'rename' ? props.naming.name : '');
  const [type, setType] = useState<CsvFieldType>('text');
  const [busy, setBusy] = useState(false);
  const title = translate(props.naming.kind === 'new' ? 'cmsSources.column.newTitle' : 'cmsSources.column.rename');
  const ready = name.trim() !== '' && name.trim().length <= CSV_SOURCE_LIMITS.columnNameCharsMax && !busy;
  const save = async (close: () => void) => {
    if (!ready) {
      return;
    }
    setBusy(true);
    const saved = await props.onSave(name.trim(), type);
    setBusy(false);
    if (saved) {
      close();
    }
  };
  return (
    <Popup className="modal confirm-dialog csv-column-dialog" role="dialog" label={title} onClose={props.onClose}>
      {({ close }) => (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void save(close);
          }}
        >
          <div className="modal-header">{title}</div>
          <div className="modal-body">
            <label>
              {translate('cmsSources.column.name')}
              <input autoFocus value={name} maxLength={CSV_SOURCE_LIMITS.columnNameCharsMax} onChange={(event) => setName(event.target.value)} />
            </label>
            {props.naming.kind === 'new' && (
              <div className="csv-field">
                <span className="csv-field-label">{translate('cmsSources.column.type')}</span>
                <Dropdown ariaLabel={translate('cmsSources.column.type')} value={type} options={fieldTypeOptions(translate)} onChange={setType} />
              </div>
            )}
          </div>
          <div className="modal-footer">
            <button type="button" onClick={close}>
              {translate('cmsSources.column.cancel')}
            </button>
            <button type="submit" className="primary" disabled={!ready}>
              {translate('cmsSources.column.save')}
            </button>
          </div>
        </form>
      )}
    </Popup>
  );
}
