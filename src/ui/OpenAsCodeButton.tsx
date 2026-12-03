// The `{}` button a CMS form's head carries to open the file behind the form as code, in the Files panel's editor.
// One component, so the data file view and the content entry view look and read the same; its `{}` is the app's one
// code button (CodeBraceButton.tsx), and this adds only the wait while the form saves.
import { useState } from 'react';
import { assert } from '../../shared/core/assert';
import { useTranslate } from '../lib/i18n/useTranslate';
import { CodeBraceButton } from './CodeBraceButton';

export interface OpenAsCodeButtonProps {
  /** Saves what the form still holds, then opens the file; it reports its own failures. */
  readonly onOpen: () => Promise<void>;
}

export function OpenAsCodeButton({ onOpen }: OpenAsCodeButtonProps) {
  const translate = useTranslate();
  // A second press while the first one saves would open the file twice.
  const [busy, setBusy] = useState(false);
  const label = translate('cms.view.openAsCode');
  assert(label.length > 0, 'OpenAsCodeButton: the label is translated');
  return (
    <CodeBraceButton
      className="cms-open-code"
      label={label}
      availability={busy ? 'disabled' : 'enabled'}
      onClick={() => {
        setBusy(true);
        void onOpen().finally(() => setBusy(false));
      }}
    />
  );
}
