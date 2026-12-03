// The Packages screen, small enough for a test page: the real screen under the app's own stylesheets, at the
// Settings panel's width, over stand-in hosts. The test that bundles it (test/renderer/packages/packagesScreen.test.js)
// describes stand-in sites with the real service in Node and hands the states, a plan, search hits and a package's
// details in as `window.packagesHostInput`; this page parses them with the screen's own parsers and draws one panel
// per state. Nothing here reaches a project or the network.
import { createRoot } from 'react-dom/client';
import PackagesScreen from '../../src/features/packages/PackagesScreen';
import type { PackagesHost } from '../../src/lib/packagesHost';
import { changeNames } from '../../shared/properties/packages/packagesContract';
import { parsePackageDetails, parsePackagesPlan, parsePackagesState, parseSearchHits } from '../../shared/properties/packages/packagesReplies';
import { ConfirmHost } from '../../src/ui/ConfirmDialog';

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

function host(state: unknown, options: { readonly look: boolean }): PackagesHost {
  // Allowing a check and running it change what is read next, as the real host does: the security check finds nothing.
  let current = parsePackagesState(state);
  return {
    project: `packages-${Math.random()}`,
    access: options.look ? { kind: 'look', missing: 'code' } : { kind: 'change' },
    read: () => Promise.resolve({ ok: true, value: current }),
    consent: (request) => {
      asked.push(`consent:${request.check}`);
      current = { ...current, online: { ...current.online, [request.check]: request.allow ? 'allowed' : 'declined' } };
      return Promise.resolve({ ok: true, value: current });
    },
    check: () => {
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
      return Promise.resolve({ ok: true, value: hits });
    },
    details: (name) => {
      asked.push(`details:${name}`);
      return Promise.resolve({ ok: true, value: details });
    },
    plan: (request) => {
      asked.push(`plan:${request.change.kind}:${changeNames(request.change).join(',')}:${request.scripts}`);
      return Promise.resolve({ ok: true, value: plan });
    },
    start: () => Promise.resolve({ ok: false, error: { code: 'busy' } }),
    job: () => Promise.resolve({ ok: true, value: { job: undefined, log: '' } }),
    cancel: () => Promise.resolve({ ok: true, value: { cancelled: true } }),
    record: () => undefined,
    watch: () => () => undefined,
    openFile: options.look ? undefined : (file) => asked.push(`open:${file}`),
    openFonts: () => asked.push('open:fonts'),
  };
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
            <PackagesScreen host={host(panel.get('state'), { look: panel.get('look') === true })} />
          </div>
        );
      })}
      <ConfirmHost />
    </div>
  );
}

const root = document.getElementById('root');
if (root === null) {
  throw new Error('Assertion failed: the page has a root');
}
createRoot(root).render(<Panels />);
Reflect.set(window, 'packagesHostReady', true);
