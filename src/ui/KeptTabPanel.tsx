import { memo, type ReactNode } from 'react';

// One inspector tab's panel, kept mounted while another tab is showing.
//
// Why: the Style panel resolves its rules, cascade and selector chips
// asynchronously (stylesheet inventory, page scan, canvas queries). Mounting it
// on every switch back from Settings painted it empty for a frame or more and
// then filled it in, which read as a flicker. A kept panel switches by display
// alone, so it reappears exactly as it was left. Desktop and Studio both wrap
// their Style and Settings panels in this, so the two shells switch tabs the
// same way.
//
// While hidden, the panel is not rendered again: the editor renders several
// times per page edit, and a hidden panel drew every one of them for nobody
// (docs/perf/edit-latency.md, "Panel redraws"). It catches up in the render that
// shows it, in the same commit as the tab switch, so it never paints stale. Its
// own state and effects stay live meanwhile, as before.
//
// `display: contents` lets the panel's children lay out as direct children of
// the inspector column, as they did before the wrapper existed.
export function KeptTabPanel({ shown, children }: { readonly shown: boolean; readonly children: ReactNode }) {
  return (
    <div style={{ display: shown ? 'contents' : 'none' }}>
      <HeldWhileHidden shown={shown}>{children}</HeldWhileHidden>
    </div>
  );
}

const HeldWhileHidden = memo(
  function HeldWhileHidden({ children }: { readonly shown: boolean; readonly children: ReactNode }): ReactNode {
    return children;
  },
  // Skips the render while the next props hide the panel; a shown panel renders as any child would.
  (_previous, next) => !next.shown,
);
