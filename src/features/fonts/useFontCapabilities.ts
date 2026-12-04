// What a configured font supports, asked of the host when its Advanced section opens (fontCapabilities.ts), using
// only the services the person agreed to contact. Undefined while it is being checked; a failure is the same as
// knowing nothing (every field stays whole, with "Couldn't check"), so no toast interrupts the card for it.
import { useEffect, useState } from 'react';
import { UNKNOWN_CAPABILITIES, type FontCapabilities } from '../../../shared/properties/fonts/fontCapabilities';
import { NETWORK_CATALOGS } from '../../../shared/properties/fonts/fontProviderRegistry';
import type { FontsHost } from '../../lib/fontsHost';
import { hasOnlineConsent } from './fontsMemory';

export function useFontCapabilities(
  host: FontsHost,
  font: { readonly cssVariable: string; readonly revision: string; readonly wanted: boolean },
): FontCapabilities | undefined {
  const { cssVariable, revision, wanted } = font;
  const key = `${cssVariable}\0${revision}`;
  const [state, setState] = useState<{ readonly key: string; readonly value: FontCapabilities } | undefined>(undefined);
  useEffect(() => {
    if (!wanted) {
      return undefined;
    }
    let live = true;
    const online = NETWORK_CATALOGS.filter((service) => hasOnlineConsent(service));
    host.capabilities({ cssVariable, online }).then(
      (result) => {
        if (live) {
          setState({ key, value: result.ok ? result.value : UNKNOWN_CAPABILITIES });
        }
      },
      (failure: unknown) => {
        console.warn('What the font supports could not be read.', failure);
        if (live) {
          setState({ key, value: UNKNOWN_CAPABILITIES });
        }
      },
    );
    return () => {
      live = false;
    };
  }, [host, cssVariable, key, wanted]);
  return state?.key === key ? state.value : undefined;
}
