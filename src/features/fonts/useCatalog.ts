// The online catalog for the screen: asked of the host once the person agreed to contact Fontsource, kept for the
// session (the host keeps it for a day), so typing filters it at once. A failure is a toast; typing a name by hand
// still works without it.
import { useCallback, useEffect, useState } from 'react';
import type { FontCatalog } from '../../../shared/properties/fonts/fontCatalog';
import { useTranslate } from '../../lib/i18n/useTranslate';
import type { FontsHost } from '../../lib/fontsHost';
import { confirmDialog } from '../../ui/ConfirmDialog';
import { reportErrorToast } from '../../ui/errorNotices';
import { FONT_ERROR_KEYS } from './fontsText';
import { hasOnlineConsent, rememberOnlineConsent } from './fontsMemory';

export type CatalogLoad =
  { readonly kind: 'off' } | { readonly kind: 'loading' } | { readonly kind: 'ready'; readonly catalog: FontCatalog } | { readonly kind: 'failed' };

let kept: FontCatalog | undefined;

export interface CatalogAccess {
  readonly load: CatalogLoad;
  /** Asks once, in the app's own dialog, then loads; true when the person agreed. */
  readonly turnOn: () => Promise<boolean>;
}

export function useCatalog(host: FontsHost): CatalogAccess {
  const translate = useTranslate();
  const [load, setLoad] = useState<CatalogLoad>(() =>
    kept !== undefined ? { kind: 'ready', catalog: kept } : hasOnlineConsent() ? { kind: 'loading' } : { kind: 'off' },
  );
  const fetchList = useCallback(() => {
    setLoad({ kind: 'loading' });
    host.catalog().then(
      (result) => {
        if (result.ok) {
          kept = result.value;
          setLoad({ kind: 'ready', catalog: result.value });
        } else {
          reportErrorToast(translate(FONT_ERROR_KEYS[result.error.code]));
          setLoad({ kind: 'failed' });
        }
      },
      (failure: unknown) => {
        console.warn('The font list could not be read.', failure);
        reportErrorToast(translate('fonts.error.onlineUnreachable'));
        setLoad({ kind: 'failed' });
      },
    );
  }, [host, translate]);
  useEffect(() => {
    if (kept === undefined && hasOnlineConsent()) {
      fetchList();
    }
  }, [fetchList]);
  const turnOn = useCallback(async (): Promise<boolean> => {
    if (!hasOnlineConsent()) {
      const answer = await confirmDialog({
        title: translate('fonts.online.consentTitle'),
        body: translate('fonts.online.consentBody'),
        confirmLabel: translate('fonts.online.consentConfirm'),
      });
      if (answer !== true) {
        return false;
      }
      rememberOnlineConsent();
    }
    if (kept === undefined) {
      fetchList();
    } else {
      setLoad({ kind: 'ready', catalog: kept });
    }
    return true;
  }, [fetchList, translate]);
  return { load, turnOn };
}
