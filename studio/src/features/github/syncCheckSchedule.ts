export const SYNC_CHECK_LIMITS = {
  /** How often an open, visible editor asks whether GitHub has new commits (one `git ls-remote` on the server). */
  intervalMs: 60_000,
  /**
   * The shortest gap between two checks that coming back to the editor starts (tab shown again, window focused).
   * Switching windows back and forth costs at most one check in this time, and a person who returns after longer
   * than this hears about GitHub's new commits at once instead of up to a minute later.
   */
  resumeGapMsMin: 10_000,
} as const satisfies Record<string, number>;

/**
 * When the sync notice asks the server whether GitHub moved (SyncNotice.tsx). Checks run on open, on a timer while the
 * editor is visible, and when the person comes back to it; never two at once, and coming back never checks again
 * within `resumeGapMsMin` of the last check. The clock and visibility are passed in so the rules are tested without a DOM.
 */
export class SyncCheckSchedule {
  private lastStartMs: number | undefined;
  private running = false;
  constructor(
    private readonly clock: { readonly nowMs: () => number; readonly hidden: () => boolean },
    private readonly check: () => Promise<void>,
  ) {}
  /** The editor opened, or the timer fired: checks unless the editor is hidden or a check is running. */
  async tick(): Promise<void> {
    if (this.clock.hidden()) {
      return;
    }
    await this.start();
  }
  /** The person came back to the editor: checks unless the last check began within `resumeGapMsMin`. */
  async resumed(): Promise<void> {
    if (this.clock.hidden()) {
      return;
    }
    const last = this.lastStartMs;
    if (last !== undefined) {
      if (this.clock.nowMs() - last < SYNC_CHECK_LIMITS.resumeGapMsMin) {
        return;
      }
    }
    await this.start();
  }
  private async start(): Promise<void> {
    if (this.running) {
      return;
    }
    this.running = true;
    this.lastStartMs = this.clock.nowMs();
    try {
      await this.check();
    } finally {
      this.running = false;
    }
  }
}
