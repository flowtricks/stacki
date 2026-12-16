import { assert } from '../../vendor/stacki/shared/core/assert';

export const GITHUB_FOLLOW_LIMITS = {
  /**
   * A runaway guard, not a budget: follows one wake-up runs back to back while pushes keep arriving during them.
   * A follow takes seconds and a person or a CI job pushes a handful of times in a row at most, so a real burst stays
   * well under five; this sits more than ten times above that. A loop that reaches it is a bug or a push storm, and the
   * push still pending is not lost: the editor's own check for GitHub's new commits (SyncNotice) finds it.
   */
  roundsMax: 64,
} as const satisfies Record<string, number>;

/** What a push asked of the loop: it started a run, or it rides on the run already going. */
export type GitHubFollowRequest = 'started' | 'pending';

/**
 * Follows GitHub pushes one at a time (cloudflare/worker.ts). A push that arrives while a follow runs never queues a
 * second run and is never dropped: the running loop follows once more after the current follow, for as long as pushes
 * keep arriving. Pushes during one follow collapse into one more follow, because a follow takes in everything GitHub has.
 */
export class GitHubFollowLoop {
  private state: 'idle' | 'running' | 'again' = 'idle';
  constructor(
    private readonly follow: () => Promise<void>,
    private readonly report: (event: { readonly kind: 'failed'; readonly error: string } | { readonly kind: 'runaway'; readonly rounds: number }) => void,
  ) {}
  /** A push arrived. `run` is handed the loop to keep alive when this push started one (the Durable Object's waitUntil). */
  request(run: (loop: Promise<void>) => void): GitHubFollowRequest {
    if (this.state === 'idle') {
      this.state = 'running';
      run(this.drain());
      return 'started';
    }
    this.state = 'again';
    return 'pending';
  }
  private async drain(): Promise<void> {
    try {
      for (let round = 1; round <= GITHUB_FOLLOW_LIMITS.roundsMax; round++) {
        assert(this.state !== 'idle', 'A follow runs only while one is asked for');
        this.state = 'running';
        try {
          await this.follow();
        } catch (error: unknown) {
          // A failed follow is an operating failure (GitHub or the container down). A push that arrived during it
          // still gets its own try; without one the loop ends and the next push or open editor tries again.
          this.report({ kind: 'failed', error: String(error) });
        }
        if (this.state === 'running') {
          return;
        }
      }
      this.report({ kind: 'runaway', rounds: GITHUB_FOLLOW_LIMITS.roundsMax });
    } finally {
      this.state = 'idle';
    }
  }
}
