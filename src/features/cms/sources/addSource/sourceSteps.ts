// The Add source dialog's kind steps, by source kind. The dialog shell (AddSourceDialog.tsx) owns the flow every kind
// shares: choose a kind, the kind's own step, Review changes (highlighted code before anything is written), done. A
// kind plugs in one component here; it gathers what that kind needs and hands back what to plan and how to add it.
// Only kinds with a registered step are offered in the Add source menu: the CSV step is registered now
// (registeredSteps.ts), the sheet link, API and feed stages add theirs beside it.
import type { ComponentType } from 'react';
import { assert } from '../../../../../shared/core/assert';
import type { RemoteResult } from '../../../../../shared/properties/cmsRemote';
import type { SourcePlanRequest, SourceStart, SourceStep } from '../../../../../shared/properties/cmsSources/csvSourceContract';
import { GENERATED_SOURCE_KINDS, type GeneratedSourceKind } from '../../../../../shared/properties/cmsSources/sourceKinds';
import type { MessageKey } from '../../../../../shared/properties/i18n/messageRef';

/** What a kind's step hands the shell once the person has set the source up. */
export interface ReadyToReview {
  /** What the host plans (and the review shows) before anything is written. */
  readonly request: SourcePlanRequest;
  /** The collection the source becomes; the done step opens it. */
  readonly collection: string;
  /** Writes the reviewed plan; `revision` names the plan the person saw. */
  readonly add: (revision: string) => Promise<RemoteResult<SourceStep>>;
}

export interface KindStepProps {
  readonly projectPath: string;
  readonly start: SourceStart;
  /** What the step last handed over, when the person came back from the review to change it. */
  readonly previous: ReadyToReview | undefined;
  /** Hands the shell what to plan; the step draws StepFooter (StepFooter.tsx) last, with the button that calls this. */
  readonly onReady: (ready: ReadyToReview) => void;
}

// The steps registered in this window: one per kind, set once when the module that owns it loads.
const steps = new Map<GeneratedSourceKind, ComponentType<KindStepProps>>();
// Why a registered kind cannot be added in this window (the REST source in Studio), asked when the menu opens.
const unavailable = new Map<GeneratedSourceKind, () => MessageKey | undefined>();

export function registerSourceStep(kind: GeneratedSourceKind, step: ComponentType<KindStepProps>, whyUnavailable?: () => MessageKey | undefined): void {
  assert(!steps.has(kind), `A source kind registers one step: ${kind}`);
  steps.set(kind, step);
  if (whyUnavailable !== undefined) {
    unavailable.set(kind, whyUnavailable);
  }
}

/** Why `kind` cannot be added in this window, as a catalog key for the row's tooltip; undefined when it can. */
export function sourceStepUnavailable(kind: GeneratedSourceKind): MessageKey | undefined {
  return unavailable.get(kind)?.();
}

export function sourceStepOf(kind: GeneratedSourceKind): ComponentType<KindStepProps> | undefined {
  return steps.get(kind);
}

/** The kinds the menu offers, in the registry's order. */
export function registeredKinds(): readonly GeneratedSourceKind[] {
  const kinds = GENERATED_SOURCE_KINDS.filter((kind) => steps.has(kind));
  assert(kinds.length === steps.size, 'Every registered step is a generated kind');
  return kinds;
}
