// The Fonts screen, small enough for a test page: the real FontsScreen under the app's own stylesheets, at the
// Settings panel's width, over a stand-in host. The test that bundles it (test/renderer/fonts/fontsScreen.test.js)
// describes a copy of the Lumos test site with the real service in Node and hands the states in as
// `window.fontsHostInput`; this page parses them with the screen's own parser and draws one panel per state.
import { createRoot } from 'react-dom/client';
import FontsScreen from '../../src/features/fonts/FontsScreen';
import { parseFontInspection, parseFontPlan, parseFontsState } from '../../shared/properties/fonts/fontsReplies';
import type { FontsAccess, FontsHost } from '../../src/lib/fontsHost';
import { ConfirmHost } from '../../src/ui/ConfirmDialog';

const input: unknown = Reflect.get(window, 'fontsHostInput');
if (typeof input !== 'object' || input === null) {
  throw new Error('Assertion failed: the host input is an object');
}
const given = new Map(Object.entries(input));
const panels: unknown = given.get('panels');
if (!Array.isArray(panels)) {
  throw new Error('Assertion failed: the panels are a list');
}
const panelList: readonly unknown[] = panels;
const inspection = parseFontInspection(given.get('inspection'));
const plan = parseFontPlan(given.get('plan'));

function hostOf(state: unknown, access: FontsAccess): FontsHost {
  const parsed = parseFontsState(state);
  return {
    project: `demo-${Math.random()}`,
    access,
    read: () => Promise.resolve({ ok: true, value: parsed }),
    inspect: () => Promise.resolve({ ok: true, value: inspection }),
    choose: () => Promise.resolve({ ok: true, value: inspection }),
    pathOf: () => undefined,
    preview: () => Promise.resolve({ ok: true, value: plan }),
    setUp: () => Promise.resolve({ ok: false, error: { code: 'changed' } }),
    revert: () => Promise.resolve({ ok: false, error: { code: 'undo-gone' } }),
    record: () => undefined,
    watch: () => () => undefined,
  };
}

function Panels() {
  return (
    <div style={{ display: 'flex', gap: 24, padding: 16, alignItems: 'flex-start' }}>
      {panelList.map((entry, index) => {
        const panel = new Map(Object.entries(typeof entry === 'object' && entry !== null ? entry : {}));
        const access: FontsAccess = panel.get('look') === true ? { kind: 'look', missing: 'code' } : { kind: 'change' };
        return (
          <div key={index} data-panel={String(panel.get('name'))} style={{ width: 300, padding: 12, background: 'var(--bg-panel, #1b1b1b)', borderRadius: 8 }}>
            <FontsScreen host={hostOf(panel.get('state'), access)} notify={() => undefined} />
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
Reflect.set(window, 'fontsHostReady', true);
