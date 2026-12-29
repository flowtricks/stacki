// The background runs of the Packages screen: one at a time for the whole app (two package managers in one project
// would fight over node_modules, and in two projects over the shared cache), each with a phase the screen shows, an
// output log kept from its end, a cancel, and the outcome once it ends. A start returns at once; the work goes on
// here and the screen asks for its status, so nothing blocks the window.
import { randomUUID } from 'node:crypto';
import { assert } from '../../../shared/core/assert';
import type { FailedBuild, JobKind, JobOutcome, JobPhase, JobStatus, PackageJob } from '../../../shared/properties/packages/packagesContract';
import { PACKAGES_LIMITS } from '../../../shared/properties/packages/packagesLimits';

export interface JobControl {
  readonly signal: AbortSignal;
  readonly log: (text: string) => void;
  readonly phase: (phase: JobPhase) => void;
  /** Keeps a failed test build's output on its own, so neither build's error is lost in the whole run's output. */
  readonly failedBuild: (build: FailedBuild) => void;
}

interface Entry {
  readonly root: string;
  job: PackageJob;
  log: string;
  failedBuilds: readonly FailedBuild[];
  readonly controller: AbortController;
}

export class PackageJobs {
  private current: Entry | undefined;
  /** The last finished run per project, so the screen can say how it ended after it was closed and opened. */
  private readonly finished = new Map<string, Entry>();
  private static readonly FINISHED_MAX = 16;

  constructor(private readonly now: () => number) {}

  busy(): boolean {
    return this.current !== undefined;
  }

  /** Starts `work` in the background; undefined when another run is out. */
  start(
    root: string,
    kind: JobKind,
    subject: { readonly name: string; readonly count: number },
    work: (control: JobControl) => Promise<JobOutcome>,
  ): string | undefined {
    if (this.current !== undefined) {
      return undefined;
    }
    assert(subject.count >= 1, 'A run changes at least one package');
    assert(subject.count <= PACKAGES_LIMITS.updateNamesMax, 'A run changes a bounded number of packages');
    const { name, count } = subject;
    const id = randomUUID();
    const entry: Entry = {
      root,
      job: { id, kind, name, count, state: 'running', phase: 'installing', startedAt: this.now() },
      log: '',
      failedBuilds: [],
      controller: new AbortController(),
    };
    this.current = entry;
    const control: JobControl = {
      signal: entry.controller.signal,
      log: (text) => {
        entry.log = (entry.log + text).slice(-PACKAGES_LIMITS.logCharsMax);
      },
      phase: (phase) => {
        if (entry.job.state === 'running') {
          entry.job = { ...entry.job, phase };
        }
      },
      failedBuild: (build) => {
        entry.failedBuilds = [...entry.failedBuilds, build];
        assert(entry.failedBuilds.length <= 2, 'A run builds the changed site once and the unchanged site once');
      },
    };
    void work(control)
      .catch((failure: unknown): JobOutcome => {
        // A thrown error inside a run is a bug, not an outcome (AGENTS.md §3): the run is closed so the app is not
        // left busy, the person is told to check their package files, and the error is thrown again, loudly.
        setImmediate(() => {
          throw failure;
        });
        return { kind: 'recovery', reason: 'install-failed', files: ['package.json'] };
      })
      .then((outcome) => {
        entry.job = { id, kind, name, count, state: 'finished', outcome, startedAt: entry.job.startedAt };
        this.finished.delete(root);
        this.finished.set(root, entry);
        for (const oldest of this.finished.keys()) {
          if (this.finished.size <= PackageJobs.FINISHED_MAX) {
            break;
          }
          this.finished.delete(oldest);
        }
        assert(this.current === entry, 'Only the running job finishes');
        this.current = undefined;
      });
    return id;
  }

  cancel(root: string): void {
    if (this.current?.root === root) {
      this.current.controller.abort();
    }
  }

  status(root: string): JobStatus {
    const entry = this.current?.root === root ? this.current : this.finished.get(root);
    if (entry === undefined) {
      return { job: undefined, log: '', failedBuilds: [] };
    }
    return { job: entry.job, log: entry.log.slice(-PACKAGES_LIMITS.logReplyCharsMax), failedBuilds: entry.failedBuilds };
  }

  /** Resolves once no run is out; for tests and for a host closing down. Bounded by the runs' own time limits. */
  async idle(pollMs = 20): Promise<void> {
    const deadline = this.now() + 4 * PACKAGES_LIMITS.installMsMax;
    while (this.current !== undefined && this.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, pollMs));
    }
  }
}
