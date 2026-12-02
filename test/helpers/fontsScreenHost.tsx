// The Fonts screen, small enough for a test page: the real FontsScreen under the app's own stylesheets, at the
// Settings panel's width, over a stand-in host. The test that bundles it (test/renderer/fonts/fontsScreen.test.js)
// describes copies of the Lumos test site with the real service in Node and hands the states in as
// `window.fontsHostInput`, with the font bytes each card draws (by CSS variable), a stored catalog and preview
// bytes; this page parses them with the screen's own parsers and draws one panel per state. Every change the
// screen asks for is answered with the one real plan the test made, and never written.
import { createRoot } from 'react-dom/client';
import FontsScreen from '../../src/features/fonts/FontsScreen';
import { parseCatalogReply } from '../../shared/properties/fonts/fontCatalog';
import type { FontSample } from '../../shared/properties/fonts/fontChanges';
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
const changePlan = parseFontPlan(given.get('changePlan'));
const catalog = parseCatalogReply(given.get('catalog'));

function bytesOf(base64: unknown): Uint8Array {
  if (typeof base64 !== 'string') {
    throw new Error('Assertion failed: font bytes come as base64');
  }
  return Uint8Array.from(atob(base64), (character) => character.charCodeAt(0));
}

const samplesInput: unknown = given.get('samples');
const samples = new Map<string, FontSample>(
  Object.entries(typeof samplesInput === 'object' && samplesInput !== null ? samplesInput : {}).map(([variable, base64]) => [
    variable,
    { kind: 'faces', faces: [{ weight: '100 900', style: 'normal', bytes: bytesOf(base64) }] },
  ]),
);
const previewBytes = bytesOf(given.get('preview'));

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
    previewChange: () => Promise.resolve({ ok: true, value: changePlan }),
    change: () => Promise.resolve({ ok: false, error: { code: 'changed' } }),
    recover: () => Promise.resolve({ ok: false, error: { code: 'nothing-to-recover' } }),
    catalog: () => Promise.resolve({ ok: true, value: catalog }),
    onlinePreview: () => Promise.resolve({ ok: true, value: { bytes: previewBytes } }),
    sample: (request) => Promise.resolve({ ok: true, value: samples.get(request.cssVariable) ?? { kind: 'missing', reason: 'online-off' } }),
    fileSample: () => Promise.resolve({ ok: true, value: { kind: 'missing', reason: 'unreadable' } }),
    openFile: undefined,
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
          <div key={index} data-panel={String(panel.get('name'))} style={{ width: 320, padding: 12, background: 'var(--bg-panel, #1b1b1b)', borderRadius: 8 }}>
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
