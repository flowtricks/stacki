// The Packages panel, small enough for a test page: the real screen under the app's own stylesheets, at panel widths,
// over stand-in hosts, with the app's own toast stack. The test that bundles it (test/renderer/packages/
// packagesScreen.test.js) describes stand-in sites with the real service in Node and hands the states, a plan, search
// hits and a package's details in as `window.packagesHostInput`; this page parses them with the screen's own parsers
// and draws one panel per entry. A panel can be offline (every online answer is "offline"), or have a change running
// (its job is mid-install, with output) or one that failed (its job ends put back, so the failure toast shows). The
// help topics and plain reasons the screen accepts are handed back on `window.packagesHelp` for the help check.
// Nothing here reaches a project or the network.
import { createRoot, type Root } from 'react-dom/client';
import PackagesScreen from '../../src/features/packages/PackagesScreen';
import { HELP_KEYS, HELP_TOPICS, PLAIN_REASONS } from '../../src/features/packages/helpTopics';
import type { PackagesHost } from '../../src/lib/packagesHost';
import { toRecord } from '../../shared/core/record';
import { changeNames, type JobOutcome, type JobStatus, type PlanNotice } from '../../shared/properties/packages/packagesContract';
import { parsePackageDetails, parsePackagesPlan, parsePackagesState, parseSearchHits } from '../../shared/properties/packages/packagesReplies';
import { ConfirmHost } from '../../src/ui/ConfirmDialog';
import { ToastStack } from '../../src/features/notifications/ToastStack';
import { useToastStack } from '../../src/features/notifications/useToastStack';
import { useErrorToasts } from '../../src/ui/errorNotices';
import type { ToastNotice } from '../../src/ui/toastNotice';

const input: unknown = Reflect.get(window, 'packagesHostInput');
if (typeof input !== 'object' || input === null) {
  throw new Error('Assertion failed: the host input is an object');
}
const given = new Map(Object.entries(input));
const panels: unknown = given.get('panels');
if (!Array.isArray(panels)) {
  throw new Error('Assertion failed: the panels are a list');
}
const panelList: readonly unknown[] = panels;
const plan = parsePackagesPlan(given.get('plan'));
const hits = parseSearchHits(given.get('hits'));
const details = parsePackageDetails(given.get('details'));
const asked: string[] = [];
Reflect.set(window, 'packagesAsked', asked);
Reflect.set(window, 'packagesHelp', { topics: [...HELP_TOPICS], keys: Object.values(HELP_KEYS), plain: Object.keys(PLAIN_REASONS) });

type Mode = 'normal' | 'look' | 'offline' | 'running' | 'failed';

const LOG = '> npm install gsap@3.13.0 zod@1.4.0 --save-prod --no-audit --no-fund --ignore-scripts\n\nadded 2 packages, changed 1 package in 3s\n';

// What a real Astro 7 build prints when a page has a mistake.
const BROKEN_BEFORE = "[CompilerError] Expected corresponding JSX closing tag for 'p'.\n  Location:\n    /Users/me/Sites/vets/src/pages/about.astro:14:12";
const failedOutput = (error: string): string =>
  `> astro build\n\n05:45:07 [build] output: "server"\n05:45:07 [build] adapter: @astrojs/node\n05:45:07 [build] Building static entrypoints...\n05:45:07 [ERROR] [vite] ✗ Build failed in 169ms\n${error}\n  Stack trace:\n    at compile (file:///Users/me/Sites/vets/node_modules/astro/dist/core/compile/compile.js:61:2)\n\nnode build exited with code 1.`;

function jobOf(mode: Mode): JobStatus {
  if (mode === 'running') {
    return {
      job: { id: 'run-1', kind: 'update-many', name: 'gsap', count: 2, state: 'running', phase: 'installing', startedAt: Date.now() },
      log: LOG,
      failedBuilds: [],
    };
  }
  if (mode === 'failed') {
    return {
      job: {
        id: `failed-${Math.random()}`,
        kind: 'update',
        name: 'gsap',
        count: 1,
        state: 'finished',
        outcome: { kind: 'restored', reason: 'build-failed', buildBefore: 'failed' },
        startedAt: Date.now(),
      },
      log: `${LOG}${failedOutput("Cannot find module 'gsap/all'")}`,
      failedBuilds: [
        { site: 'changed', error: "Cannot find module 'gsap/all'", output: failedOutput("Cannot find module 'gsap/all'") },
        { site: 'unchanged', error: BROKEN_BEFORE, output: failedOutput(BROKEN_BEFORE) },
      ],
    };
  }
  return { job: undefined, log: '', failedBuilds: [] };
}

function host(state: unknown, mode: Mode): PackagesHost {
  // Allowing a check and running it change what is read next, as the real host does: the security check finds nothing.
  let current = parsePackagesState(state);
  const offline = { ok: false, error: { code: 'offline' } } as const;
  return {
    project: `packages-${Math.random()}`,
    access: mode === 'look' ? { kind: 'look', missing: 'code' } : { kind: 'change' },
    read: () => Promise.resolve({ ok: true, value: current }),
    consent: (request) => {
      asked.push(`consent:${request.check}`);
      current = { ...current, online: { ...current.online, [request.check]: request.allow ? 'allowed' : 'declined' } };
      return Promise.resolve({ ok: true, value: current });
    },
    check: () => {
      if (mode === 'offline') {
        return Promise.resolve(offline);
      }
      const online = current.online;
      current = {
        ...current,
        online: {
          ...online,
          updatesCheckedAt: online.updates === 'allowed' ? (online.updatesCheckedAt ?? Date.now()) : undefined,
          securityCheckedAt: online.security === 'allowed' ? Date.now() : undefined,
        },
      };
      return new Promise((resolve) => setTimeout(() => resolve({ ok: true, value: current }), 150));
    },
    flags: (names) => {
      asked.push(`flags:${names.length}`);
      return Promise.resolve({ ok: true, value: names.filter((name) => name === 'astro-seo').map((name) => ({ name, deprecated: true })) });
    },
    search: (text) => {
      asked.push(`search:${text}`);
      return Promise.resolve(mode === 'offline' ? offline : { ok: true, value: hits });
    },
    details: (name) => {
      asked.push(`details:${name}`);
      return Promise.resolve(mode === 'offline' ? offline : { ok: true, value: { ...details, name } });
    },
    plan: (request) => {
      asked.push(`plan:${request.change.kind}:${changeNames(request.change).join(',')}:${request.scripts}`);
      return Promise.resolve({ ok: true, value: plan });
    },
    start: () => Promise.resolve({ ok: false, error: { code: 'busy' } }),
    job: () => Promise.resolve({ ok: true, value: jobOf(mode) }),
    cancel: () => Promise.resolve({ ok: true, value: { cancelled: true } }),
    record: () => undefined,
    watch: () => () => undefined,
    openFile: mode === 'look' ? undefined : (file) => asked.push(`open:${file}`),
    openFonts: () => asked.push('open:fonts'),
  };
}

function modeOf(value: unknown): Mode {
  const modes: readonly Mode[] = ['normal', 'look', 'offline', 'running', 'failed'];
  const found = modes.find((mode) => mode === value);
  return found ?? 'normal';
}

function Toasts() {
  const { notices, push, dismiss } = useToastStack<ToastNotice>();
  useErrorToasts(push, dismiss);
  return <ToastStack notices={notices} dismiss={dismiss} />;
}

function Panels() {
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 24, padding: 16, alignItems: 'flex-start' }}>
      {panelList.map((entry, index) => {
        const panel = new Map(Object.entries(typeof entry === 'object' && entry !== null ? entry : {}));
        return (
          <div
            key={index}
            data-panel={String(panel.get('name'))}
            style={{ width: Number(panel.get('width') ?? 300), boxSizing: 'border-box', padding: 12, background: 'var(--bg-panel, #1b1b1b)', borderRadius: 8 }}
          >
            <PackagesScreen host={host(panel.get('state'), modeOf(panel.get('mode')))} />
          </div>
        );
      })}
      <ConfirmHost />
      <Toasts />
    </div>
  );
}

const root = document.getElementById('root');
if (root === null) {
  throw new Error('Assertion failed: the page has a root');
}
createRoot(root).render(<Panels />);

// The question whether to keep a change on a site that was already broken, on a panel of its own that the test opens
// and closes: a run goes on, ends in the question, and is answered as the real host answers it.
const QUESTION = {
  id: 'question-1',
  kind: 'update',
  name: 'gsap',
  count: 1,
  startedAt: 1,
} as const;
const QUESTION_BUILDS = jobOf('failed').failedBuilds;
let questionJob: JobStatus = { job: { ...QUESTION, state: 'running', phase: 'checking' }, log: LOG, failedBuilds: [] };
const endQuestion = (id: string, outcome: JobOutcome): void => {
  questionJob = { job: { ...QUESTION, id, state: 'finished', outcome }, log: LOG, failedBuilds: outcome.kind === 'kept' ? [] : QUESTION_BUILDS };
};
const panelState = (name: string): unknown =>
  panelList
    .map((entry) => new Map(Object.entries(toRecord(entry) ?? {})))
    .find((panel) => panel.get('name') === name)
    ?.get('state');
// An untested version and a new settings file in one change, with settings of both reasons left behind.
const NOTICES: readonly PlanNotice[] = [
  { kind: 'untested-version', name: '@astrojs/cloudflare', version: '16.0.0', tested: '15' },
  {
    kind: 'cloudflare-config',
    source: 'wrangler.jsonc',
    left: [
      { path: 'vars.STRIPE_SECRET_KEY', reason: { kind: 'secret' } },
      { path: 'alias,define,dev', reason: { kind: 'tool', text: 'Move `alias` and `define` to your Vite configuration.' } },
    ],
  },
];
let questionRoot: Root | undefined;
Reflect.set(window, 'packagesQuestion', {
  open: () => {
    const element = document.createElement('div');
    element.dataset['question'] = '';
    element.style.width = '380px';
    document.body.append(element);
    questionRoot = createRoot(element);
    questionRoot.render(
      <PackagesScreen
        host={{
          ...host(panelState('astro-380'), 'normal'),
          project: 'packages-question',
          job: () => Promise.resolve({ ok: true, value: questionJob }),
          plan: () => Promise.resolve({ ok: true, value: { ...plan, notices: NOTICES } }),
          start: (request) => {
            asked.push(`start:${request.kind}:${request.kind === 'keep' ? request.token : ''}`);
            endQuestion('question-kept', { kind: 'kept', undo: undefined, build: 'failed' });
            return Promise.resolve({ ok: true, value: { id: 'question-kept' } });
          },
          cancel: () => {
            asked.push('undo-broken');
            endQuestion(QUESTION.id, { kind: 'restored', reason: 'build-failed', buildBefore: 'failed' });
            return Promise.resolve({ ok: true, value: { cancelled: true } });
          },
        }}
      />,
    );
  },
  close: () => {
    questionRoot?.unmount();
    document.querySelector('[data-question]')?.remove();
  },
  ask: () => endQuestion(QUESTION.id, { kind: 'broken-before', offer: 'offer-1', error: 'different' }),
});
Reflect.set(window, 'packagesHostReady', true);
