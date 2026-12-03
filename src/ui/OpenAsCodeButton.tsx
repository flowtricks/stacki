// The `{}` button a CMS form's head carries to open the file behind the form as code, in the Files panel's editor.
// One component, so the data file view and the content entry view look and read the same. The braces are the app's
// sign for "this as code" (the SEO editors' code toggle, Settings → Folders → Open config).
import { useState } from 'react';
import { assert } from '../../shared/core/assert';
import { useTranslate } from '../lib/i18n/useTranslate';
import { BracesIcon } from './Icons';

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
    <button
      type="button"
      className="ghost cms-open-code"
      aria-label={label}
      data-tooltip={label}
      disabled={busy}
      onClick={() => {
        setBusy(true);
        void onOpen().finally(() => setBusy(false));
      }}
    >
      <BracesIcon size={13} />
    </button>
  );
}
