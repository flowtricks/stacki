// Whether the Style panel is on screen, and the notices it is owed while it is not.
//
// Why: Desktop keeps the Style panel mounted behind the Settings tab (src/ui/KeptTabPanel.tsx), so it reappears as it
// was left. Held there, React does not render it, but its own subscriptions still ran: every change to the host, every
// answer the canvas sent and every rendering of the page woke its fields and re-resolved its rules, 8 to 14 commits and
// up to half a second at 6x CPU per prop picked in the Settings tab (docs/perf/edit-latency.md, "Panel redraws").
//
// How: the panel's wake-ups (host changes, the computed-value caches, the canvas's renderings, the poll) go through
// `whileAwake`. While the panel is hidden a wake-up is noted, not delivered; showing the panel delivers each noted one
// once, in the commit that shows it, so it catches up to the page as it is then. Data the panel keeps for later (an
// undo's reloaded stylesheet) is never held back: only the re-render and re-ask it would cause. A host that never
// hides the panel (Studio) never calls `sleepStylePanel`, and every wake-up is delivered at once, as before.

let asleep = false;
// The wake-ups noted while hidden, each once: bounded by the panel's subscriptions.
const owed = new Set<() => void>();

/** The panel is hidden: wake-ups are noted, not delivered, until `wakeStylePanel`. */
export function sleepStylePanel(): void {
  asleep = true;
}

/** The panel is shown: every wake-up noted while it was hidden is delivered once. */
export function wakeStylePanel(): void {
  asleep = false;
  const due = [...owed];
  owed.clear();
  for (const listener of due) {
    listener();
  }
}

/** Whether the panel is on screen, for a poll that does its own asking. */
export function stylePanelAwake(): boolean {
  return !asleep;
}

/** `listener`, delivered while the panel is shown and noted for later while it is hidden. */
export function whileAwake(listener: () => void): () => void {
  return () => {
    if (asleep) {
      owed.add(listener);
      return;
    }
    listener();
  };
}

/** A subscription that ended forgets any wake-up still owed to it. */
export function forgetOwed(listener: () => void): void {
  owed.delete(listener);
}
