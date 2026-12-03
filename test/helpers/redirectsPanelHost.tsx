// The Redirects screen, small enough for a test page: the real screen under the app's own stylesheets, one panel per
// state at the width the test names, over stand-in hosts. The test that bundles it
// (test/renderer/redirects/redirectsPanel.test.js) describes copies of the Lumos test site with the real service in
// Node and hands the states in as `window.redirectsHostInput`; this page parses them with the screen's own parser. A
// change is refused as "changed" (the probe looks, it does not write), and every control's help entry is handed to the
// probe as `window.redirectControls`, so it can hold each drawn control to it.
import { createRoot } from 'react-dom/client';
import RedirectsScreen from '../../src/features/redirects/RedirectsScreen';
import { REDIRECT_CONTROL_HELP } from '../../src/features/redirects/redirectHelp';
import type { RedirectsHost } from '../../src/lib/redirectsHost';
import { parseRedirectsState } from '../../shared/properties/redirects/redirectsReplies';
import { ConfirmHost } from '../../src/ui/ConfirmDialog';

const input: unknown = Reflect.get(window, 'redirectsHostInput');
if (typeof input !== 'object' || input === null) {
  throw new Error('Assertion failed: the host input is an object');
}
const panels: unknown = Reflect.get(input, 'panels');
if (!Array.isArray(panels)) {
  throw new Error('Assertion failed: the panels are a list');
}
const panelList: readonly unknown[] = panels;
Reflect.set(window, 'redirectControls', REDIRECT_CONTROL_HELP);

function host(name: string, state: unknown, options: { readonly look: boolean }): RedirectsHost {
  const { look } = options;
  const parsed = parseRedirectsState(state);
  return {
    project: `redirects-${name}`,
    access: look ? { kind: 'file' } : { kind: 'all' },
    read: () => Promise.resolve({ ok: true, value: parsed }),
    preview: () => Promise.resolve({ ok: false, error: { code: 'changed' } }),
    change: () => Promise.resolve({ ok: false, error: { code: 'changed' } }),
    revert: () => Promise.resolve({ ok: false, error: { code: 'undo-gone' } }),
    readSource: () => Promise.resolve({ ok: false, error: { code: 'not-found' } }),
    saveSource: () => Promise.resolve({ ok: false, error: { code: 'changed' } }),
    record: () => undefined,
    watch: () => () => undefined,
    openFile: look ? undefined : () => undefined,
    undo: () => Promise.resolve(),
    openAstroOptions: () => undefined,
  };
}

function Panels() {
  return (
    <div style={{ display: 'flex', gap: 24, padding: 16, alignItems: 'flex-start' }}>
      {panelList.map((entry, index) => {
        const panel = new Map(Object.entries(typeof entry === 'object' && entry !== null ? entry : {}));
        const name = String(panel.get('name'));
        const width = Number(panel.get('width'));
        return (
          // The Settings panel's frame: its width and its 12px inner gutter, on the panel's own fill.
          <div key={index} data-panel={name} style={{ width, boxSizing: 'border-box', flex: '0 0 auto', padding: 12, background: 'var(--bg-panel, #1b1b1b)' }}>
            <RedirectsScreen host={host(name, panel.get('state'), { look: panel.get('look') === true })} />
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
