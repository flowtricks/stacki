// Which editor panels render, how often and for how long: the measure behind docs/perf/edit-latency.md
// ("Panel redraws"). Off unless asked for, like the edit trace (editTrace.ts): turn it on from the console with
// `localStorage.setItem('stacki.trace', 'renders')` (or `'edits renders'` for both) and reload; read it with
// `window.stackiRenderTrace.take()`, which hands over the renders recorded since the last take.
//
// Why React's Profiler: it reports each committed render of a subtree with the time React spent in it
// (`actualDuration`), so a panel's cost per edit is measured where it is paid, not guessed from a CPU profile.
// Off, `RenderProbe` renders its children and nothing else: no Profiler, no record, no cost.

import { Profiler, type ProfilerOnRenderCallback, type ReactNode } from 'react';

export const RENDER_TRACE_LIMITS = {
  /** Renders kept between two takes; later ones are counted in `dropped`, not stored. */
  rendersMax: 20_000,
} as const satisfies Record<string, number>;

export interface PanelRender {
  readonly panel: string;
  readonly phase: 'mount' | 'update' | 'nested-update';
  /** React's time in the panel's subtree for this commit. */
  readonly durationMs: number;
  /** Epoch milliseconds, the commit's time. */
  readonly atMs: number;
}

function requested(): boolean {
  try {
    const value = window.localStorage.getItem('stacki.trace') ?? '';
    return value.split(/[\s,]+/).includes('renders');
  } catch {
    return false;
  }
}

export const renderTraceOn: boolean = typeof window !== 'undefined' && requested();

const renders: PanelRender[] = [];
let dropped = 0;

const record: ProfilerOnRenderCallback = (id, phase, actualDuration, _base, _start, commitTime) => {
  if (renders.length < RENDER_TRACE_LIMITS.rendersMax) {
    renders.push({ panel: id, phase, durationMs: actualDuration, atMs: performance.timeOrigin + commitTime });
  } else {
    dropped += 1;
  }
};

if (renderTraceOn) {
  Object.defineProperty(window, 'stackiRenderTrace', {
    configurable: true,
    value: {
      take: (): { readonly renders: readonly PanelRender[]; readonly dropped: number } => {
        const taken = { renders: renders.splice(0), dropped };
        dropped = 0;
        return taken;
      },
    },
  });
}

/** A panel's subtree, measured when the render trace is on (see the file comment); otherwise its children alone. */
export function RenderProbe({ name, children }: { readonly name: string; readonly children: ReactNode }): ReactNode {
  if (!renderTraceOn) {
    return children;
  }
  return (
    <Profiler id={name} onRender={record}>
      {children}
    </Profiler>
  );
}
