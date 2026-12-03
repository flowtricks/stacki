// The Config screen with its Hosting and Add-ons rows (the old Site screen's), small enough for a test page: the real
// screen and the real "Add a server adapter" dialog over stand-in hosts that record every call. The test that bundles
// it (test/renderer/configOptions/configHostingChromium.test.js) reads copies of a fixture site with the real services
// in Node and hands the states, plans and add-on views in as `window.siteHostingInput`; this page parses each with the
// screen's own parsers and draws one panel per state.
import { createRoot } from 'react-dom/client';
import { AdapterDialog } from '../../src/features/pages/rendering/AdapterDialog';
import ConfigOptionsScreen from '../../src/features/configOptions/ConfigOptionsScreen';
import type { SiteHostingHost } from '../../src/lib/siteHostingHost';
import type { SiteIntegrationsHost } from '../../src/lib/siteIntegrationsHost';
import type { ConfigOptionsHost } from '../../src/lib/configOptionsHost';
import { parseHostingPlan, type HostingChange } from '../../shared/properties/siteHosting';
import { parseIntegrationPlan, parseIntegrationsView } from '../../shared/properties/siteIntegrations';
import { parseConfigOptionsState } from '../../shared/properties/configOptions/configOptionsReplies';
import { ConfirmHost } from '../../src/ui/ConfirmDialog';

const input: unknown = Reflect.get(window, 'siteHostingInput');
if (typeof input !== 'object' || input === null) {
  throw new Error('Assertion failed: the harness input is an object');
}
const given = new Map(Object.entries(input));
const panels: unknown = given.get('panels');
if (!Array.isArray(panels)) {
  throw new Error('Assertion failed: the panels are a list');
}
const panelList: readonly unknown[] = panels;
const plansGiven: unknown = given.get('hostingPlans');
if (typeof plansGiven !== 'object' || plansGiven === null) {
  throw new Error('Assertion failed: the hosting plans are an object');
}
const hostingPlans = new Map(Object.entries(plansGiven).map(([kind, plan]) => [kind, parseHostingPlan(plan)]));
const integrationPlan = parseIntegrationPlan(given.get('integrationPlan'));
const view = parseIntegrationsView(given.get('integrations'));
const calls: string[] = [];
Reflect.set(window, 'siteHostingCalls', calls);

const ok = <T,>(value: T) => Promise.resolve({ ok: true as const, value });

function hostingHost(): SiteHostingHost {
  const planOf = (change: HostingChange) => {
    const plan = hostingPlans.get(change.kind);
    if (plan === undefined) {
      throw new Error(`Assertion failed: a plan for ${change.kind}`);
    }
    return plan;
  };
  return {
    unavailable: undefined,
    facts: () => ok({ hostAdapter: 'vercel' as const }),
    plan: (change) => {
      calls.push(`plan:${JSON.stringify(change)}`);
      return ok(planOf(change));
    },
    apply: (request) => {
      calls.push(`apply:${JSON.stringify(request)}`);
      return ok({ undo: 'step-1', packageRemoved: request.removePackage });
    },
    addServerAdapter: (close) => (
      <AdapterDialog
        close={close}
        host={{
          adapterUnavailable: undefined,
          planAdapter: (adapter) => {
            calls.push(`planAdapter:${String(adapter)}`);
            const plan = planOf({ kind: 'adapter', adapter: 'vercel', then: 'server' });
            return ok({ adapter: 'vercel', fromHost: true, packageName: '@astrojs/vercel', files: plan.files });
          },
          addAdapter: (adapter) => {
            calls.push(`addAdapter:${adapter}`);
            return ok(undefined);
          },
          drawDiff: (file) => <pre className="harness-diff">{file.after}</pre>,
        }}
      />
    ),
  };
}

function integrationsHost(): SiteIntegrationsHost {
  return {
    read: () => ok(view),
    plan: (edit) => {
      calls.push(`planIntegration:${JSON.stringify(edit)}`);
      return ok({ ...integrationPlan, edit });
    },
    apply: (request) => {
      calls.push(`applyIntegration:${JSON.stringify(request)}`);
      return ok({ undo: 'step-2', packageRemoved: false });
    },
    openFile: (file, at) => calls.push(`open:${file}:${at.line}-${at.lineLast ?? at.line}`),
  };
}

function configHost(state: unknown, options: { readonly look: boolean }): ConfigOptionsHost {
  const { look } = options;
  const parsed = parseConfigOptionsState(state);
  return {
    project: `hosting-${Math.random()}`,
    access: look ? { kind: 'look', missing: 'code' } : { kind: 'change' },
    read: () => ok(parsed),
    preview: () => Promise.resolve({ ok: false, error: { code: 'changed' } }),
    change: () => Promise.resolve({ ok: false, error: { code: 'changed' } }),
    revert: () => Promise.resolve({ ok: false, error: { code: 'undo-gone' } }),
    readSource: () => Promise.resolve({ ok: false, error: { code: 'not-found' } }),
    saveSource: () => Promise.resolve({ ok: false, error: { code: 'changed' } }),
    record: () => undefined,
    watch: () => () => undefined,
    openFile: undefined,
    openView: (target) => calls.push(`view:${target}`),
    hosting: hostingHost(),
    integrations: integrationsHost(),
  };
}

// Each panel's host is made once: the screen reads again whenever its host changes, so a host made per render would
// never settle.
const panelHosts = panelList.map((entry) => {
  const panel = new Map(Object.entries(typeof entry === 'object' && entry !== null ? entry : {}));
  return { name: String(panel.get('name')), host: configHost(panel.get('state'), { look: panel.get('look') === true }) };
});

function Panels() {
  return (
    <div style={{ display: 'flex', gap: 24, padding: 16, alignItems: 'flex-start' }}>
      {panelHosts.map(({ name, host }) => (
        <div key={name} data-panel={name} style={{ width: 380, padding: 12, background: 'var(--bg-panel, #1b1b1b)', borderRadius: 8 }}>
          <ConfigOptionsScreen host={host} notify={() => undefined} />
        </div>
      ))}
      <ConfirmHost />
    </div>
  );
}

const root = document.getElementById('root');
if (root === null) {
  throw new Error('Assertion failed: the page has a root');
}
createRoot(root).render(<Panels />);
