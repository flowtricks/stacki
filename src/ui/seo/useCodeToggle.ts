// The `{}` switch of an editor. Leaving the code view with edits that are not saved asks first.
import { useRef, useState } from 'react';
import { useTranslate } from '../../lib/i18n/useTranslate';
import { confirmDialog } from '../ConfirmDialog';

export function useCodeToggle(): { readonly on: boolean; readonly toggle: () => void; readonly onDirtyChange: (dirty: boolean) => void } {
  const translate = useTranslate();
  const [on, setOn] = useState(false);
  const dirty = useRef(false);
  const toggle = (): void => {
    if (!on || !dirty.current) {
      setOn(!on);
      return;
    }
    void confirmDialog({
      title: translate('seo.code.discard.title'),
      body: translate('seo.code.discard.body'),
      confirmLabel: translate('seo.code.discard.confirm'),
      cancelLabel: translate('seo.code.discard.keep'),
      danger: true,
    }).then((answer) => {
      if (answer === true) {
        dirty.current = false;
        setOn(false);
      }
    });
  };
  return {
    on,
    toggle,
    onDirtyChange: (next) => {
      dirty.current = next;
    },
  };
}
