// The Audits panel's own "Add audit" button, at the end of the list, so adding an audit does not hide in the header's ⋯.
// A secondary fill button (adding is not the panel's main action, so it is not the blue primary). It opens the recommended
// audits of the project's own tools (lint/RecommendedPicker.tsx); the panel shows it only while they have one to add.
import { useTranslate } from '../../lib/i18n/useTranslate';
import { PlusIcon } from '../../ui/Icons';

export function AddAuditButton(props: { readonly onPick: () => void }) {
  const translate = useTranslate();
  return (
    <button type="button" className="audits-add" data-tooltip={translate('auditsUi.lint.addRecommended')} onClick={props.onPick}>
      <PlusIcon size={12} />
      {translate('auditsUi.add.button')}
    </button>
  );
}
