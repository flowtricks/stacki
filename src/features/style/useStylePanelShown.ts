// Tells the Style panel whether it is on screen (model/panelActivity.ts), for a host that keeps it mounted while
// hidden. Called by the host around the panel, not inside it: a hidden panel is not rendered at all
// (src/ui/KeptTabPanel.tsx), so it never learns from its own props that it was hidden.

import { useLayoutEffect } from 'react';
import { sleepStylePanel, wakeStylePanel } from './model/panelActivity';

/** Holds the panel's wake-ups while `shown` is false; delivers them, before paint, once it is shown again. */
export function useStylePanelShown({ shown }: { readonly shown: boolean }): void {
  useLayoutEffect(() => {
    if (shown) {
      wakeStylePanel();
      return undefined;
    }
    sleepStylePanel();
    // A panel that goes away hidden (the page closed, the inspector unmounted) leaves the next one awake.
    return wakeStylePanel;
  }, [shown]);
}
