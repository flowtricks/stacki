// When the preview's dev server is restarted after a change it never loads by itself (docs/preview-restart.md).
//
// Main reports what changed (`dev:projectChange`): a trigger (an Astro or TypeScript config, or the packages), an
// install of Stacki's own beginning or ending, or install activity in node_modules. This decides when, by these rules:
//
//   1. Debounce. A restart waits `debounceMs` after the last trigger or install activity, so a burst of changes (an
//      agent writing the config three times, an install's lockfile and marker) is one restart.
//   2. Installs. While an install of Stacki's own runs, nothing restarts; an outside install holds it back through its
//      activity (rule 1), and its finishing files are the trigger.
//   3. Holds. The app says what must not be interrupted (`hold`): typing in a field or in canvas text (a reload would
//      take the caret and the words not yet saved), an AI turn (it may be reading the preview, and it changes files in
//      bursts), a start already under way. A hold is asked again every `holdPollMs`; past its bound the restart is
//      not forced: the person is offered it ("Restart needed"). No preview at all (stopped, or none yet) drops the
//      change: the next start loads it anyway.
//   4. A cap. At most `autoRestartsMax` restarts in `autoRestartWindowMs`; one more is offered instead of made, so a
//      tool that rewrites a config in a loop cannot keep the preview restarting. The supervisor's own bound on
//      restarting a crashed server (previewSupervisor.ts) is unchanged and separate.
//
// The state is a union; every wait is a timer this owns and clears; time and the world are injected, so the whole
// schedule is tested with a fake clock (test/renderer/preview/restartScheduler.test.js).
import { assert } from '../../../../shared/core/assert';
import type { DevProjectChange } from '../../../../shared/ipc/devServerControl';

export const RESTART_SCHEDULE_LIMITS = {
  /** Quiet after the last change before restarting. */
  debounceMs: 1_000,
  /** How often a hold is asked again. */
  holdPollMs: 1_000,
  /** The longest typing, a start or a busy server holds a restart back before it is offered instead. */
  holdMsMax: 120_000,
  /** The same for an install: a large one takes minutes. */
  installHoldMsMax: 600_000,
  /** The same for an AI turn, which can run a long time and ends by itself. */
  aiTurnHoldMsMax: 1_800_000,
  /** Restarts made without being asked, per window. */
  autoRestartsMax: 3,
  autoRestartWindowMs: 60_000,
  /** Installs of Stacki's own at once (installActivity.ts holds the same bound in main). */
  installsRunningMax: 8,
} as const satisfies Record<string, number>;

/** What holds a restart back for now. `starting`: a start or restart already under way; `busy`: main is restarting. */
export type RestartHold = 'install' | 'typing' | 'ai-turn' | 'starting' | 'busy';

/** What the app says about holding: one of the holds, nothing, or no preview (the change is dropped). */
export type RestartGate = RestartHold | 'no-preview' | undefined;

/**
 * How a restart went. `current`: the server had already loaded the change; `refused`: not one Stacki can restart;
 * `config-invalid`: the Astro config does not load, so the running server was kept and nothing restarted. That one is
 * not counted against the cap (no restart happened), and the next change to the config asks again.
 */
export type RestartOutcome = 'restarted' | 'current' | 'busy' | 'refused' | 'failed' | 'config-invalid';

export type RestartSchedule =
  | { readonly kind: 'idle' }
  | { readonly kind: 'waiting'; readonly changedAtMs: number; readonly dueAtMs: number }
  | { readonly kind: 'holding'; readonly changedAtMs: number; readonly hold: RestartHold; readonly sinceMs: number }
  | { readonly kind: 'restarting'; readonly changedAtMs: number }
  /** Offered instead of made: past the cap, or held back too long. Stays until a restart happens or the preview goes. */
  | { readonly kind: 'prompt'; readonly changedAtMs: number; readonly why: 'cap' | 'held' };

export type SchedulerTimerHandle = ReturnType<typeof setTimeout> | number;

export interface RestartSchedulerTimers {
  readonly setTimeout: (callback: () => void, delayMs: number) => SchedulerTimerHandle;
  readonly clearTimeout: (timer: SchedulerTimerHandle | undefined) => void;
  readonly now: () => number;
}

export interface RestartSchedulerEnvironment {
  readonly gate: () => RestartGate;
  /** Restarts the server for a change seen at `changedAtMs`. A rejection counts as `failed`. */
  readonly restart: (changedAtMs: number) => Promise<RestartOutcome>;
  readonly onChange: (schedule: RestartSchedule) => void;
  readonly timers?: RestartSchedulerTimers;
}

export interface RestartScheduler {
  readonly notify: (change: DevProjectChange) => void;
  /** A restart happened another way (the person's, main's own): what was pending is loaded. */
  readonly restarted: () => void;
  readonly state: () => RestartSchedule;
  readonly stop: () => void;
}

const realTimers: RestartSchedulerTimers = {
  setTimeout: (callback, delayMs) => globalThis.setTimeout(callback, delayMs),
  clearTimeout: (timer) => {
    if (timer !== undefined) {
      globalThis.clearTimeout(timer);
    }
  },
  now: () => Date.now(),
};

export function createRestartScheduler(environment: RestartSchedulerEnvironment): RestartScheduler {
  const scheduler = new Scheduler(environment);
  return {
    notify: (change) => scheduler.notify(change),
    restarted: () => scheduler.restarted(),
    state: () => scheduler.schedule,
    stop: () => scheduler.stop(),
  };
}

/** The most a hold may last before the restart is offered instead. */
export function holdMsMax(hold: RestartHold): number {
  switch (hold) {
    case 'install': {
      return RESTART_SCHEDULE_LIMITS.installHoldMsMax;
    }
    case 'ai-turn': {
      return RESTART_SCHEDULE_LIMITS.aiTurnHoldMsMax;
    }
    case 'typing':
    case 'starting':
    case 'busy': {
      return RESTART_SCHEDULE_LIMITS.holdMsMax;
    }
    default: {
      const unreachable: never = hold;
      return unreachable;
    }
  }
}

class Scheduler {
  schedule: RestartSchedule = { kind: 'idle' };
  private readonly timers: RestartSchedulerTimers;
  private timer: SchedulerTimerHandle | undefined;
  private stopped = false;
  private installs = 0;
  private quietSinceMs = 0;
  private restarts: readonly number[] = [];
  // A change that arrived while a restart ran: the restart may have started before it was written.
  private changedDuringRestartMs: number | undefined = undefined;
  // Bumped by stop and by a restart made elsewhere, so a restart's late answer decides nothing.
  private generation = 0;

  constructor(private readonly environment: RestartSchedulerEnvironment) {
    this.timers = environment.timers ?? realTimers;
  }

  notify(change: DevProjectChange): void {
    if (this.stopped) {
      return;
    }
    const now = this.timers.now();
    switch (change.kind) {
      case 'install': {
        this.installs = change.state === 'begun' ? this.installs + 1 : Math.max(0, this.installs - 1);
        assert(this.installs <= RESTART_SCHEDULE_LIMITS.installsRunningMax, 'RestartScheduler: installs at once are bounded');
        this.quietSinceMs = now;
        this.wait(now);
        return;
      }
      case 'activity': {
        this.quietSinceMs = now;
        this.wait(now);
        return;
      }
      case 'trigger': {
        assert(change.triggers.length > 0, 'RestartScheduler: a trigger names what changed');
        this.quietSinceMs = now;
        this.changed(change.atMs, now);
        return;
      }
      default: {
        const unreachable: never = change;
        return unreachable;
      }
    }
  }

  restarted(): void {
    if (this.stopped) {
      return;
    }
    this.generation += 1;
    this.changedDuringRestartMs = undefined;
    this.clear();
    this.enter({ kind: 'idle' });
  }

  stop(): void {
    this.stopped = true;
    this.generation += 1;
    this.clear();
  }

  // A change to load: a new wait, or folded into the one under way.
  private changed(atMs: number, now: number): void {
    const schedule = this.schedule;
    switch (schedule.kind) {
      case 'idle': {
        this.enter({ kind: 'waiting', changedAtMs: atMs, dueAtMs: now + RESTART_SCHEDULE_LIMITS.debounceMs });
        this.arm(RESTART_SCHEDULE_LIMITS.debounceMs);
        return;
      }
      case 'waiting':
      case 'holding': {
        const changedAtMs = Math.max(schedule.changedAtMs, atMs);
        if (schedule.kind === 'waiting') {
          this.enter({ kind: 'waiting', changedAtMs, dueAtMs: now + RESTART_SCHEDULE_LIMITS.debounceMs });
          this.arm(RESTART_SCHEDULE_LIMITS.debounceMs);
        } else {
          this.enter({ ...schedule, changedAtMs });
        }
        return;
      }
      case 'restarting': {
        this.changedDuringRestartMs = Math.max(this.changedDuringRestartMs ?? 0, atMs);
        return;
      }
      case 'prompt': {
        this.enter({ ...schedule, changedAtMs: Math.max(schedule.changedAtMs, atMs) });
        return;
      }
      default: {
        const unreachable: never = schedule;
        return unreachable;
      }
    }
  }

  // Activity pushes a pending restart back; with nothing pending it is only remembered (`quietSinceMs`).
  private wait(now: number): void {
    const schedule = this.schedule;
    if (schedule.kind === 'waiting') {
      this.enter({ ...schedule, dueAtMs: now + RESTART_SCHEDULE_LIMITS.debounceMs });
      this.arm(RESTART_SCHEDULE_LIMITS.debounceMs);
    }
  }

  private enter(next: RestartSchedule): void {
    this.schedule = next;
    this.environment.onChange(next);
  }

  private arm(delayMs: number): void {
    assert(delayMs >= 0, 'RestartScheduler: a wait is not negative');
    this.clear();
    this.timer = this.timers.setTimeout(() => void this.due(), delayMs);
  }

  private clear(): void {
    this.timers.clearTimeout(this.timer);
    this.timer = undefined;
  }

  // The wait is over: restart, hold, offer, or drop.
  private async due(): Promise<void> {
    this.timer = undefined;
    const schedule = this.schedule;
    if (this.stopped) {
      return;
    }
    if (schedule.kind !== 'waiting') {
      if (schedule.kind !== 'holding') {
        return;
      }
    }
    const now = this.timers.now();
    const quietForMs = now - this.quietSinceMs;
    if (quietForMs < RESTART_SCHEDULE_LIMITS.debounceMs) {
      // Activity since this wait was set: the install is still going.
      this.arm(RESTART_SCHEDULE_LIMITS.debounceMs - quietForMs);
      return;
    }
    const gate: RestartGate = this.installs > 0 ? 'install' : this.environment.gate();
    if (gate === 'no-preview') {
      this.enter({ kind: 'idle' });
      return;
    }
    if (gate !== undefined) {
      this.hold(schedule, gate, now);
      return;
    }
    const recent = this.restarts.filter((atMs) => now - atMs < RESTART_SCHEDULE_LIMITS.autoRestartWindowMs);
    this.restarts = recent;
    if (recent.length >= RESTART_SCHEDULE_LIMITS.autoRestartsMax) {
      this.enter({ kind: 'prompt', changedAtMs: schedule.changedAtMs, why: 'cap' });
      return;
    }
    await this.restartNow(schedule.changedAtMs, now);
  }

  private hold(schedule: Extract<RestartSchedule, { kind: 'waiting' | 'holding' }>, hold: RestartHold, now: number): void {
    const sinceMs = schedule.kind === 'holding' && schedule.hold === hold ? schedule.sinceMs : now;
    if (now - sinceMs >= holdMsMax(hold)) {
      this.enter({ kind: 'prompt', changedAtMs: schedule.changedAtMs, why: 'held' });
      return;
    }
    this.enter({ kind: 'holding', changedAtMs: schedule.changedAtMs, hold, sinceMs });
    this.arm(RESTART_SCHEDULE_LIMITS.holdPollMs);
  }

  private async restartNow(changedAtMs: number, now: number): Promise<void> {
    this.generation += 1;
    const generation = this.generation;
    this.changedDuringRestartMs = undefined;
    this.enter({ kind: 'restarting', changedAtMs });
    const outcome = await this.environment.restart(changedAtMs).catch((): RestartOutcome => 'failed');
    if (this.stopped || generation !== this.generation) {
      return;
    }
    if (outcome === 'restarted') {
      this.restarts = [...this.restarts, now];
      assert(this.restarts.length <= RESTART_SCHEDULE_LIMITS.autoRestartsMax, 'RestartScheduler: restarts stay within the cap');
    }
    if (outcome === 'busy') {
      this.hold({ kind: 'waiting', changedAtMs, dueAtMs: now }, 'busy', this.timers.now());
      return;
    }
    const later = this.changedDuringRestartMs;
    this.changedDuringRestartMs = undefined;
    if (later !== undefined && outcome !== 'failed') {
      // Written while the server restarted: it may have read the file before. Main answers `current` if not.
      const at = this.timers.now();
      this.enter({ kind: 'waiting', changedAtMs: later, dueAtMs: at + RESTART_SCHEDULE_LIMITS.debounceMs });
      this.arm(RESTART_SCHEDULE_LIMITS.debounceMs);
      return;
    }
    // `failed` is the supervisor's from here (dev:exit): the stopped screen, its output and its Restart.
    this.enter({ kind: 'idle' });
  }
}
