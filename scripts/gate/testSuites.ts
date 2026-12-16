// The test suites that need something unusual, keyed by repository path. Every
// other `*.test.js` and `*.test.ts` under test/ runs as `node <file>` in the
// shared pool (testDiscovery.ts finds them). A key that names no test file is
// an error, so this list cannot go stale; the move tool rewrites its keys when
// a test moves.

export interface SuiteOptions {
  // `alone`: after the pool, one at a time, with nothing else running. For
  // suites that measure timing or drive a real window.
  readonly phase?: 'alone';
  // Why a failure is tolerated: the gate reports it and passes. Every entry
  // says what makes it flaky, so it can be fixed rather than forgotten.
  readonly flaky?: string;
  // `electron`: run under the Electron binary rather than Node.
  readonly runner?: 'electron';
  // Flags for Node before the file.
  readonly nodeArguments?: readonly string[];
  // `renderer`: reads the renderer bundle (dist/renderer), so a run that names
  // this suite builds it. The full gate always builds it (gatePlan.ts).
  readonly build?: 'renderer';
  // `nightly`: an endurance suite that proves the app survives a long session,
  // not that one change is right. It leaves the full gate, the CI shards and
  // the pre-push gate, and runs in its own tier (`npm test -- --tier=nightly`):
  // every night on all three platforms (nightly.yml) and on every release
  // candidate, whose final job needs it, so a release cannot ship past a red
  // one (candidate.yml). Every suite is in exactly one tier (testTiers.test.ts).
  readonly tier?: 'nightly';
}

// Node warns when it reads a typeless .ts module as ESM; the suites that load
// one through esbuild's output would print it on every run.
const QUIET_TYPELESS = ['--disable-warning=MODULE_TYPELESS_PACKAGE_JSON'];

export const TEST_SUITES: Readonly<Record<string, SuiteOptions>> = {
  'test/electron/preload/hoverCost.test.js': {
    phase: 'alone',
    flaky: 'measures hover cost in milliseconds; a loaded machine can miss the budget',
  },
  'test/renderer/style/popoverDropdown.test.js': {
    phase: 'alone',
    flaky: 'drives a real window, whose focus another window can take',
  },
  // A stylesheet read that starts before an edit can land after it under load
  // and restore the old value; until that race is understood, it runs where
  // its timing assumptions hold.
  'test/renderer/style/selectorWell.test.js': { phase: 'alone' },
  'test/electron/project/thumbs.test.js': { phase: 'alone', runner: 'electron' },
  // The canvas selection table: real mouse input in one hidden window of the built app, on a real Astro dev server.
  'test/electron/app/canvasSelection.test.js': { phase: 'alone', build: 'renderer' },
  // One section that throws as it renders, on a real Astro dev server in a hidden window of the built app: the rest stays editable.
  'test/electron/app/canvasSectionFailure.test.js': { phase: 'alone', build: 'renderer' },
  // The Style panel scrolled with the wheel and its bar on a component canvas: real input in a hidden window of the built app.
  'test/electron/app/stylePanelScroll.test.js': { phase: 'alone', build: 'renderer' },
  // The preview's automatic restart, Stop and Start: one hidden window of the built app on a real Astro dev server,
  // waiting out the one-minute restart cap on purpose (docs/preview-restart.md).
  'test/electron/app/previewAutoRestart.test.js': { phase: 'alone', build: 'renderer' },
  // Both hold the longest event-loop block to lagMsBound(). In the pool, fifteen other suites share a CI runner's
  // three or four cores, so the process is descheduled mid-slice and the measured block is the neighbours' work,
  // not this code's (331 ms on a macOS runner for slices that take about 30 ms alone). Alone, it measures the code.
  'test/electron/handlers/projectScale.test.ts': { phase: 'alone' },
  'test/renderer/ui/astroEditorScale.test.js': { phase: 'alone' },
  // Each drives a real Design mode window through timed waits (a copy drawn within 100 ms, panels within 30 s).
  // In the shared pool, up to four Electron windows share the CPU and the waits run out, on a 10-core Mac too.
  // The four took 389 of the full gate's 969 seconds (2026-12-01), and with the two below they are the
  // Design mode soaks: long sessions, so they run in the nightly tier (and before every release).
  'test/renderer/app/designMode/designModeSoak.test.js': { phase: 'alone', tier: 'nightly' },
  'test/renderer/app/designMode/designModeControlsSoak.test.js': { phase: 'alone', tier: 'nightly' },
  'test/renderer/app/designMode/designModePagesSoak.test.js': { phase: 'alone', tier: 'nightly' },
  'test/renderer/app/designMode/designModeUnlinkSoak.test.js': { phase: 'alone', tier: 'nightly' },
  'test/renderer/app/designMode/designModeCrashSoak.test.js': { tier: 'nightly' },
  'test/renderer/app/designMode/designModeResizeSoak.test.js': { tier: 'nightly' },
  // Measures a recording's frame rate; a loaded Mac records under the floor (0.8 fps on a runner, e355e30c), and
  // its rate checks fail outside CI.
  'test/electron/handlers/ai/screenRecordingElectron.test.js': { phase: 'alone' },
  // Loads an app page over the real `stacki-app:` scheme, which only Electron has.
  'test/electron/handlers/appFrameFetch.test.js': { runner: 'electron' },
  // Loads the UI kit inside an app frame over the real `stacki-app:` scheme, which only Electron has.
  'test/electron/handlers/appUiKitServe.test.js': { runner: 'electron' },
  // Samples pixels around an overlay frame composited by real Chromium, which only Electron has.
  'test/electron/handlers/appFrameTransparency.test.js': { runner: 'electron' },
  'test/scripts/build/buildLayout.test.ts': { build: 'renderer' },
  // Checks that dist/renderer/index.html exists, which only the renderer bundle (vite) writes; named alone, the
  // suite failed on a tree that had only the runtime build. The full gate always built it, so CI never saw this.
  'test/electron/lib/runtimePaths.test.js': { build: 'renderer' },
  'test/renderer/app/viteModules.test.ts': { nodeArguments: ['--experimental-vm-modules'] },
  'test/renderer/content/contentFields.test.js': { nodeArguments: QUIET_TYPELESS },
  'test/renderer/variables/fluid.test.js': { nodeArguments: QUIET_TYPELESS },
};
