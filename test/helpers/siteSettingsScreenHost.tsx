// The Site settings screen, small enough for a test page: the real screens under the app's own
// stylesheets, at the Settings panel's width, over stand-in hosts. The test that bundles it
// (test/renderer/siteSettings/siteSettingsScreen.test.js) describes copies of the Lumos test site with the real
// services in Node and hands the states and plans in as `window.siteHostInput`; this page parses them with the
// screens' own parsers and draws one panel per state.
import { createRoot } from 'react-dom/client';
import SiteSettingsScreen from '../../src/features/siteSettings/SiteSettingsScreen';
import type { SiteSettingsHost } from '../../src/lib/siteSettingsHost';
import { parseSitePlan, parseSiteSettingsState } from '../../shared/properties/siteSettings/siteSettingsReplies';
import { ConfirmHost } from '../../src/ui/ConfirmDialog';

const input: unknown = Reflect.get(window, 'siteHostInput');
if (typeof input !== 'object' || input === null) {
  throw new Error('Assertion failed: the host input is an object');
}
const given = new Map(Object.entries(input));
const panels: unknown = given.get('panels');
if (!Array.isArray(panels)) {
  throw new Error('Assertion failed: the panels are a list');
}
const panelList: readonly unknown[] = panels;
const sitePlan = parseSitePlan(given.get('sitePlan'));
const opened: string[] = [];
Reflect.set(window, 'siteOpened', opened);

function siteHost(state: unknown, options: { readonly look: boolean }): SiteSettingsHost {
  const { look } = options;
  const parsed = parseSiteSettingsState(state);
  return {
    project: `site-${Math.random()}`,
    access: look ? { kind: 'look', missing: 'code' } : { kind: 'change' },
    read: () => Promise.resolve({ ok: true, value: parsed }),
    preview: () => Promise.resolve({ ok: true, value: sitePlan }),
    change: () => Promise.resolve({ ok: false, error: { code: 'changed' } }),
    revert: () => Promise.resolve({ ok: false, error: { code: 'undo-gone' } }),
    readSource: () => Promise.resolve({ ok: false, error: { code: 'not-found' } }),
    saveSource: () => Promise.resolve({ ok: false, error: { code: 'changed' } }),
    record: () => undefined,
    watch: () => () => undefined,
    openFile: look ? undefined : (file) => opened.push(file),
    openView: (view) => opened.push(view),
  };
}

function Panels() {
  return (
    <div style={{ display: 'flex', gap: 24, padding: 16, alignItems: 'flex-start' }}>
      {panelList.map((entry, index) => {
        const panel = new Map(Object.entries(typeof entry === 'object' && entry !== null ? entry : {}));
        const look = panel.get('look') === true;
        return (
          <div key={index} data-panel={String(panel.get('name'))} style={{ width: 300, padding: 12, background: 'var(--bg-panel, #1b1b1b)', borderRadius: 8 }}>
            <SiteSettingsScreen host={siteHost(panel.get('state'), { look })} notify={() => undefined} />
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
Reflect.set(window, 'siteHostReady', true);
