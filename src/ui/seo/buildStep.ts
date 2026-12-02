// What the one build button says and whether it is the blue one, from where the editor stands. Pure, so every
// transition (idle, building, built, out of date, a failed build) is testable without a screen.
//
//   - Before any build here: "Build to see the exact result", blue when the list shown is an estimate or nothing
//     can be shown, plain otherwise.
//   - While a build runs: "Building…", off, pulsing. Nothing else on the screen says it.
//   - After a build here: "Rebuild", plain while the build matches the project, blue once it is out of date.
import { assert } from '../../../shared/core/assert';
import type { BuildFreshness } from './useGenerated';

export type BuildStepKind = 'build' | 'building' | 'rebuild';

export interface BuildStep {
  readonly kind: BuildStepKind;
  /** The blue button: the next thing to do. */
  readonly emphasis: 'primary' | 'plain';
}

export interface BuildStepInput {
  /** The host can build this project and a build would show something the preview does not. */
  readonly buildable: boolean;
  readonly building: boolean;
  readonly built: BuildFreshness | undefined;
  /** What is shown is only an estimate, or nothing can be shown at all. */
  readonly needed: 'estimate' | 'nothing' | 'exact';
}

/** The button, or undefined where no build can be made. */
export function buildStep(input: BuildStepInput): BuildStep | undefined {
  if (!input.buildable) {
    assert(!input.building, 'A build runs only where one can be made');
    return undefined;
  }
  if (input.building) {
    return { kind: 'building', emphasis: input.built === undefined && input.needed !== 'exact' ? 'primary' : 'plain' };
  }
  if (input.built !== undefined) {
    return { kind: 'rebuild', emphasis: input.built === 'stale' ? 'primary' : 'plain' };
  }
  return { kind: 'build', emphasis: input.needed === 'exact' ? 'plain' : 'primary' };
}
