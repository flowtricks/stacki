// Who hears which sections of the canvas page failed to render (shared/page/sectionFailure.ts). The frame's report is
// read where the canvas lives (previewRuntime.ts); the notice that says so needs the app's file opening, which lives in
// the app's hooks (src/app/state/appSectionFailures.ts). Neither owns the other, so the news passes through here.
// Module state, because there is one canvas.
import type { SectionFailure } from '../../../shared/page/sectionFailure';

type Listener = (failures: readonly SectionFailure[]) => void;
const listeners = new Set<Listener>();

export function reportSectionFailures(failures: readonly SectionFailure[]): void {
  for (const listener of [...listeners]) {
    listener(failures);
  }
}

export function onSectionFailures(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
