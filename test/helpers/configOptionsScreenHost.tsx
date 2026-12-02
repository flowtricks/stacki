// The Config screen, small enough for a test page: the real screen under the app's own stylesheets, at the Settings
// panel's width, over stand-in hosts, beside a Site settings screen whose "All config options" link it records. The
// test that bundles it (test/renderer/configOptions/configOptionsScreen.test.js) describes a temporary project with
// the real Config and Site settings services in Node and hands the states and a plan in as
// `window.configHostInput`; this page parses them with the screens' own parsers and draws one panel per state.
// Before drawing, it asks for the "Site and URLs" group, as the Site settings link does, so the test sees the first
// panel ("config-focus") open that section's dialog. Each preview request is recorded on `window.configPreviews`, and
// each file opened (with its line) on `window.configOpened`, for the test to read.
import { createRoot } from 'react-dom/client';
import ConfigOptionsScreen from '../../src/features/configOptions/ConfigOptionsScreen';
import SiteSettingsScreen from '../../src/features/siteSettings/SiteSettingsScreen';
import { requestConfigGroup } from '../../src/lib/configFocus';
import type { ConfigOptionsHost } from '../../src/lib/configOptionsHost';
import type { SiteSettingsHost } from '../../src/lib/siteSettingsHost';
import { parseConfigOptionsState, parseConfigPlan } from '../../shared/properties/configOptions/configOptionsReplies';
import { parseSiteSettingsState } from '../../shared/properties/siteSettings/siteSettingsReplies';
import { ConfirmHost } from '../../src/ui/ConfirmDialog';

const input: unknown = Reflect.get(window, 'configHostInput');
if (typeof input !== 'object' || input === null) {
  throw new Error('Assertion failed: the host input is an object');
}
const given = new Map(Object.entries(input));
const panels: unknown = given.get('panels');
if (!Array.isArray(panels)) {
  throw new Error('Assertion failed: the panels are a list');
}
const panelList: readonly unknown[] = panels;
const configPlan = parseConfigPlan(given.get('configPlan'));
const configSource = parseConfigSource(given.get('configSource'));
const opened: string[] = [];
Reflect.set(window, 'configOpened', opened);
const previews: unknown[] = [];
Reflect.set(window, 'configPreviews', previews);

// The link asks for "Site and URLs"; the first Config panel to draw takes it.
requestConfigGroup('site');

function parseConfigSource(text: unknown): string {
  if (typeof text !== 'string') {
    throw new Error('Assertion failed: the config source is text');
  }
  return text;
}

function configHost(name: string, state: unknown, options: { readonly look: boolean }): ConfigOptionsHost {
  const { look } = options;
  const parsed = parseConfigOptionsState(state);
  return {
    project: `project-${name}`,
    access: look ? { kind: 'look', missing: 'code' } : { kind: 'change' },
    read: () => Promise.resolve({ ok: true, value: parsed }),
    preview: (request) => {
      previews.push(request);
      return Promise.resolve({ ok: true, value: configPlan });
    },
    change: () => Promise.resolve({ ok: false, error: { code: 'changed' } }),
    revert: () => Promise.resolve({ ok: false, error: { code: 'undo-gone' } }),
    readSource: () => Promise.resolve({ ok: true, value: { file: 'astro.config.mjs', text: configSource, revision: parsed.revision, writable: true } }),
    saveSource: () => Promise.resolve({ ok: false, error: { code: 'changed' } }),
    record: () => undefined,
    watch: () => () => undefined,
    openFile: look ? undefined : (file, at) => opened.push(at === undefined ? `file:${file}` : `file:${file}@${at.line}`),
    openView: (view) => opened.push(`view:${view}`),
  };
}

function siteHost(state: unknown): SiteSettingsHost {
  const parsed = parseSiteSettingsState(state);
  return {
    project: 'project-site',
    access: { kind: 'change' },
    read: () => Promise.resolve({ ok: true, value: parsed }),
    preview: () => Promise.resolve({ ok: false, error: { code: 'changed' } }),
    change: () => Promise.resolve({ ok: false, error: { code: 'changed' } }),
    revert: () => Promise.resolve({ ok: false, error: { code: 'undo-gone' } }),
    readSource: () => Promise.resolve({ ok: false, error: { code: 'not-found' } }),
    saveSource: () => Promise.resolve({ ok: false, error: { code: 'changed' } }),
    record: () => undefined,
    watch: () => () => undefined,
    openFile: (file) => opened.push(`file:${file}`),
    openView: (view) => opened.push(`view:${view}`),
    openConfig: (group) => opened.push(`config:${group}`),
  };
}

function Panels() {
  return (
    <div style={{ display: 'flex', gap: 24, padding: 16, alignItems: 'flex-start' }}>
      {panelList.map((entry, index) => {
        const panel = new Map(Object.entries(typeof entry === 'object' && entry !== null ? entry : {}));
        const name = String(panel.get('name'));
        return (
          <div key={index} data-panel={name} style={{ width: 380, padding: 12, background: 'var(--bg-panel, #1b1b1b)', borderRadius: 8 }}>
            {panel.get('kind') === 'site' ? (
              <SiteSettingsScreen host={siteHost(panel.get('state'))} notify={() => undefined} />
            ) : (
              <ConfigOptionsScreen host={configHost(name, panel.get('state'), { look: panel.get('look') === true })} notify={() => undefined} />
            )}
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
