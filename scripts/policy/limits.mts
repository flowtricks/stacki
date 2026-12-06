// Every bound the policy tooling holds, in one place (AGENTS.md §5, §10). The
// app's bounds live in shared/core/limits.ts; these bound the tooling itself, so a
// runaway repository or hook payload fails fast instead of hanging a gate.

export const POLICY_LIMITS = {
  /**
   * Files one scan reads: a runaway guard, not a budget. The tree held 853 files on 2026-10-01 and
   * 6,817 on 2026-12-01, so the old 20,000 would have stopped every gate within a few months.
   */
  scanFilesMax: 200_000,
  /** Bytes read from one file; larger files are reported, not read. */
  fileBytesMax: 4_000_000,
  /** Violations printed in full; the rest are counted. */
  violationsPrintedMax: 200,
  /** Bytes of stdout/stderr kept from one child process. */
  childOutputBytesMax: 8_000_000,
  /** Files handed to one per-edit check. An edit touches a handful. */
  filesPerCheckMax: 200,
  /** Wall-clock budget for one child process (ESLint, tsc, Prettier). */
  childTimeoutMsMax: 300_000,
  /**
   * Wall-clock budget for one batch of Studio's own test files: a runaway guard, not a budget. A batch took about 80 s on
   * a developer's Mac and over 300 s on GitHub's macOS runner (`roleCodeFastPath` alone took 213 s there, the nightly of
   * 2026-12-06), so the 300 s child limit cut it off; this stays under the 25 minutes the whole Studio check may take
   * (`studioVerifyMsMax`, scripts/gate/testPool.ts).
   */
  studioBatchTimeoutMsMax: 900_000,
  /** Bytes accepted on a hook's stdin. Hook payloads are a few kilobytes. */
  hookPayloadBytesMax: 4_000_000,
  /** Times one agent session's stop is refused before it is let through. */
  stopContinuationsMax: 3,
  /** Characters of check output fed back to an agent in one message. */
  feedbackCharsMax: 12_000,
  /** Characters in a commit subject line. */
  commitSubjectCharsMax: 72,
} as const satisfies Record<string, number>;
