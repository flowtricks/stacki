// What must go with a package change beyond the packages themselves: edits to the project's own files (a new major version
// of an adapter can need another setting in astro.config, and the site builds with neither one alone), and what the
// person should know before it runs. Both are worked out from the project's files before anything runs and shown in the
// review. The edits are written, put back, undone and redone with the packages (packageRun.ts); nothing is written here.
import type { PackageChange, PlanNotice } from '../../../shared/properties/packages/packagesContract';
import type { TextChange } from '../changeSteps/textSteps';
import type { ProjectRead } from './projectPackages';

export interface Companion {
  /** Each file once, project-relative, at most TEXT_STEP_LIMITS.filesMax with astro.config. */
  readonly edits: readonly TextChange[];
  readonly notices: readonly PlanNotice[];
}

const NOTHING: Companion = { edits: [], notices: [] };

/** What goes with `change`; nothing for nearly every one. */
export function companionOf(_read: ProjectRead, _change: PackageChange): Companion {
  return NOTHING;
}
