// A provider's catalog for the screen: asked of the host once the person agreed to contact that provider (each
// service asked once, in the app's own dialog), kept for the session (the host keeps it for a day), so typing
// filters it at once. A failure is a toast; typing a name by hand still works without it. Google's icon families
// are a fixed list and need neither download nor consent.
import { useCallback, useEffect, useRef, useState } from 'react';
import type { FontCatalog } from '../../../shared/properties/fonts/fontCatalog';
import type { CatalogRequest } from '../../../shared/properties/fonts/fontProviderRequests';
import type { FontErrorCode } from '../../../shared/properties/fonts/fontsContract';
import type { MessageKey } from '../../lib/i18n/localeContext';
import { useTranslate } from '../../lib/i18n/useTranslate';
import type { FontsHost } from '../../lib/fontsHost';
import { confirmDialog } from '../../ui/ConfirmDialog';
import { reportErrorToast } from '../../ui/errorNotices';
import { FONT_ERROR_KEYS, serviceNameKey } from './fontsText';
import { hasOnlineConsent, rememberOnlineConsent } from './fontsMemory';

export type CatalogLoad =
  { readonly kind: 'off' } | { readonly kind: 'loading' } | { readonly kind: 'ready'; readonly catalog: FontCatalog } | { readonly kind: 'failed' };

/** Catalogs kept for the session, by request; Adobe projects a person tries are few. */
const KEPT_MAX = 12;
const kept = new Map<string, FontCatalog>();

export const FONTSOURCE_CATALOG: CatalogRequest = { catalog: 'fontsource' };

export function catalogKey(request: CatalogRequest): string {
  return request.catalog === 'adobe-kit' ? `adobe-kit:${request.project}` : request.catalog;
}

function keep(key: string, catalog: FontCatalog): void {
  kept.delete(key);
  kept.set(key, catalog);
  for (const oldest of kept.keys()) {
    if (kept.size <= KEPT_MAX) {
      break;
    }
    kept.delete(oldest);
  }
}

export interface CatalogAccess {
  readonly load: CatalogLoad;
  /** Asks once, in the app's own dialog, then loads; true when the person agreed. */
  readonly turnOn: () => Promise<boolean>;
}

/** The toast for a failed download: an Adobe project that is not there says so in its own words. */
function failureKey(request: CatalogRequest, code: FontErrorCode): MessageKey {
  if (request.catalog === 'adobe-kit' && code === 'not-found') {
    return 'fontProviders.adobe.notFound';
  }
  return FONT_ERROR_KEYS[code];
}

function initialLoad(request: CatalogRequest | undefined, key: string): CatalogLoad {
  if (request === undefined) {
    return { kind: 'off' };
  }
  const known = kept.get(key);
  if (known !== undefined) {
    return { kind: 'ready', catalog: known };
  }
  // An Adobe project is asked for only when the person presses "Show its fonts", never as they type its ID.
  return hasOnlineConsent(request.catalog) ? { kind: 'loading' } : { kind: 'off' };
}

/** `request` undefined: nothing to load (a provider whose list is not downloaded, or an Adobe ID not yet given). */
export function useCatalog(host: FontsHost, request: CatalogRequest | undefined): CatalogAccess {
  const translate = useTranslate();
  const key = request === undefined ? '' : catalogKey(request);
  const [state, setState] = useState<{ readonly key: string; readonly load: CatalogLoad }>(() => ({ key, load: initialLoad(request, key) }));
  // A different provider or project starts from what is known of it, at once, without waiting for an effect.
  const load = state.key === key ? state.load : initialLoad(request, key);
  const fetchList = useCallback(
    (asked: CatalogRequest) => {
      const askedKey = catalogKey(asked);
      setState({ key: askedKey, load: { kind: 'loading' } });
      host.catalog(asked).then(
        (result) => {
          if (result.ok) {
            keep(askedKey, result.value);
            setState((current) => (current.key === askedKey ? { key: askedKey, load: { kind: 'ready', catalog: result.value } } : current));
          } else {
            reportErrorToast(translate(failureKey(asked, result.error.code)));
            setState((current) => (current.key === askedKey ? { key: askedKey, load: { kind: 'failed' } } : current));
          }
        },
        (failure: unknown) => {
          console.warn('The font list could not be read.', failure);
          reportErrorToast(translate('fonts.error.onlineUnreachable'));
          setState((current) => (current.key === askedKey ? { key: askedKey, load: { kind: 'failed' } } : current));
        },
      );
    },
    [host, translate],
  );
  // `key` names the request, so a new object for the same list does not download it again; the request itself is
  // read when the key changes.
  const asked = useRef(request);
  asked.current = request;
  useEffect(() => {
    const now = asked.current;
    if (now !== undefined && !kept.has(catalogKey(now)) && hasOnlineConsent(now.catalog)) {
      fetchList(now);
    }
  }, [fetchList, key]);
  const turnOn = useCallback(async (): Promise<boolean> => {
    if (request === undefined) {
      return false;
    }
    if (!hasOnlineConsent(request.catalog)) {
      const provider = translate(serviceNameKey(request.catalog));
      const answer = await confirmDialog({
        title: translate('fonts.online.consentTitle'),
        body: translate('fonts.online.consentBody', { provider }),
        confirmLabel: translate('fonts.online.consentConfirm', { provider }),
      });
      if (answer !== true) {
        return false;
      }
      rememberOnlineConsent(request.catalog);
    }
    const known = kept.get(catalogKey(request));
    if (known === undefined || load.kind === 'failed') {
      fetchList(request);
    } else {
      setState({ key: catalogKey(request), load: { kind: 'ready', catalog: known } });
    }
    return true;
  }, [fetchList, load.kind, request, translate]);
  return { load, turnOn };
}
