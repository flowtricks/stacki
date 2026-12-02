// Progress for a long gate run: one line every twenty seconds, so a phase that has not printed
// anything yet is visibly alive instead of looking hung. The line is pure text; the gate owns the
// timer, the counters and the phase transitions.

export interface ProgressInput {
  /** The phase as a reader knows it: `static checks`, `test suites`. */
  readonly label: string;
  readonly done: number;
  readonly total: number;
  readonly elapsedMs: number;
}

/** `[gate] test suites: 780/1617 in 7:00, 1.86/s, ETA 7:30` — no rate or ETA until work has finished. */
export function progressLine(input: ProgressInput): string {
  if (input.total < 1) {
    throw new Error('progressLine: total is at least one');
  }
  if (!Number.isSafeInteger(input.done)) {
    throw new Error('progressLine: done is an integer');
  }
  if (input.done < 0) {
    throw new Error('progressLine: done is non-negative');
  }
  if (input.done > input.total) {
    throw new Error('progressLine: done is within total');
  }
  if (input.elapsedMs < 0) {
    throw new Error('progressLine: elapsed is non-negative');
  }
  const seconds = Math.max(input.elapsedMs / 1_000, 0.001);
  const rate = input.done / seconds;
  const remaining = input.total - input.done;
  const eta = remaining / rate;
  return `[gate] ${input.label}: ${input.done}/${input.total} in ${formatDuration(seconds)}${input.done > 0 ? `, ${rate.toFixed(2)}/s, ETA ${formatDuration(eta)}` : ''}`;
}

/** `mm:ss`, rounded; the gate's phases are minutes, not hours, but the formatter does not care. */
export function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds)) {
    throw new Error('formatDuration: seconds is finite');
  }
  if (seconds < 0) {
    throw new Error('formatDuration: seconds is non-negative');
  }
  const whole = Math.round(seconds);
  const minutes = Math.floor(whole / 60);
  const rest = whole % 60;
  return `${minutes}:${String(rest).padStart(2, '0')}`;
}
