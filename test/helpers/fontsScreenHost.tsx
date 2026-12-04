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
import { parsePackageFonts } from '../../shared/properties/fonts/fontProviderRequests';
import { parseFontCapabilities, UNKNOWN_CAPABILITIES } from '../../shared/properties/fonts/fontCapabilities';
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
// Other providers' lists, by request key (`bunny`, `fontshare`, `adobe-kit:<project>`), when a probe hands them in.
const catalogsInput: unknown = given.get('catalogs');
const catalogs = new Map(
  Object.entries(typeof catalogsInput === 'object' && catalogsInput !== null ? catalogsInput : {}).map(([key, value]: [string, unknown]) => [
    key,
    parseCatalogReply(value),
  ]),
);
const packageFonts = parsePackageFonts(given.get('packageFonts') ?? { packages: [] });
// What each font supports, by CSS variable, when a probe hands it in; unknown otherwise.
const capabilitiesInput: unknown = given.get('capabilities');
const capabilities = new Map(
  Object.entries(typeof capabilitiesInput === 'object' && capabilitiesInput !== null ? capabilitiesInput : {}).map(([variable, value]: [string, unknown]) => [
    variable,
    parseFontCapabilities(value),
  ]),
);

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
// Loose files' samples as the real service answered them in Node: one face's bytes, or the reason there is none.
const fileSamplesInput: unknown = given.get('fileSamples');
const fileSamples = new Map<string, FontSample>(
  Object.entries(typeof fileSamplesInput === 'object' && fileSamplesInput !== null ? fileSamplesInput : {}).map(
    ([file, value]: [string, unknown]): [string, FontSample] => {
      const entry = new Map<string, unknown>(Object.entries(typeof value === 'object' && value !== null ? value : {}));
      const reason = entry.get('reason');
      if (reason === 'no-file' || reason === 'too-large' || reason === 'unreadable') {
        return [file, { kind: 'missing', reason }];
      }
      const weight = entry.get('weight');
      const style = entry.get('style') === 'italic' ? 'italic' : 'normal';
      return [file, { kind: 'faces', faces: [{ weight: typeof weight === 'string' ? weight : '400', style, bytes: bytesOf(entry.get('bytes')) }] }];
    },
  ),
);
// Files the screen asked to show, for the test to read back.
const opened: string[] = [];
Reflect.set(window, 'fontsOpenedFiles', opened);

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
    catalog: (request) => {
      if (request.catalog === 'fontsource') {
        return Promise.resolve({ ok: true, value: catalog });
      }
      const other = catalogs.get(request.catalog === 'adobe-kit' ? `adobe-kit:${request.project}` : request.catalog);
      return Promise.resolve(other === undefined ? { ok: false, error: { code: 'not-found' } } : { ok: true, value: other });
    },
    packageFonts: () => Promise.resolve({ ok: true, value: packageFonts }),
    openPackages: () => undefined,
    onlinePreview: () => Promise.resolve({ ok: true, value: { bytes: previewBytes } }),
    capabilities: (request) => Promise.resolve({ ok: true, value: capabilities.get(request.cssVariable) ?? UNKNOWN_CAPABILITIES }),
    sample: (request) => Promise.resolve({ ok: true, value: samples.get(request.cssVariable) ?? { kind: 'missing', reason: 'online-off' } }),
    fileSample: (request) => Promise.resolve({ ok: true, value: fileSamples.get(request.file) ?? { kind: 'missing', reason: 'no-file' } }),
    openFile: (file, line) => {
      opened.push(`${file}:${String(line ?? '')}`);
    },
    record: () => undefined,
    watch: () => () => undefined,
  };
}

function Panels() {
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 24, padding: 16, alignItems: 'flex-start' }}>
      {panelList.map((entry, index) => {
        const panel = new Map(Object.entries(typeof entry === 'object' && entry !== null ? entry : {}));
        const access: FontsAccess = panel.get('look') === true ? { kind: 'look', missing: 'code' } : { kind: 'change' };
        return (
          <div
            key={index}
            data-panel={String(panel.get('name'))}
            style={{
              width: typeof panel.get('width') === 'number' ? Number(panel.get('width')) : 320,
              padding: 12,
              background: 'var(--bg-panel, #1b1b1b)',
              borderRadius: 8,
            }}
          >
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
