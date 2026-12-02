// A side panel filling the editor (src/lib/panelExpansion.ts): it covers the canvas area, the region the CMS and
// the Variables sheet cover (AppPanes.tsx CanvasCovers), and Escape outside a text field, a menu or a dialog puts it
// back in the side panel, as the expanded AI chat's does (DesktopAi.tsx). The canvas stays loaded under it, so the
// page and its scroll are where they were on return. The panel lays itself out for the width it is given.
import type { ReactNode } from 'react';
import { shouldEscapeExpanded } from '../../lib/panelExpansion';
import './expandedPanelCover.css';

export function ExpandedPanelCover({ label, onCollapse, children }: { readonly label: string; readonly onCollapse: () => void; readonly children: ReactNode }) {
  return (
    <div
      className="expanded-panel-cover"
      role="region"
      aria-label={label}
      onKeyDown={(event) => {
        if (shouldEscapeExpanded(event)) {
          event.preventDefault();
          onCollapse();
        }
      }}
    >
      {children}
    </div>
  );
}
