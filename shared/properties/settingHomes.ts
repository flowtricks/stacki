// One home per setting. Owner decision (2026-12-03): no setting is editable in more than one place across the
// settings-type panels (Config, Fonts, Packages, Secrets, robots.txt, Sitemap, Redirects, Publish settings, Page
// settings, the app's Settings), so a designer never meets the same choice twice and two screens can never disagree.
// The audit that led here is docs/settings-duplicates.md.
//
// How it holds by construction: `SETTING_HOMES` is one object literal keyed by the setting, so a setting can name only
// one home (a repeated key does not compile, TS1117). An astro.config option the table does not name is Config's, so
// every option Astro adds is homed without an edit here. Each panel's exposures (`PANEL_EXPOSURES`, and Config's own,
// computed from its sections) are checked against the table by `settingHomeProblems`, which the test runs: a setting
// two panels expose, a setting a panel exposes away from its home, and a setting with no home all fail it.
//
// A few panels write another panel's setting as one step of their own setup, and only while it is not set yet
// (`SETTING_PREREQUISITES`): the sitemap's setup asks for the web address it needs; making a page "Build on each
// visit" adds the adapter that needs. Once written, the value is changed only in its home.
import { assert } from '../core/assert';

/** Every settings-type panel that edits something. Ids are code, never shown. */
export const SETTING_PANELS = [
  'config',
  'fonts',
  'redirects',
  'packages',
  'sitemap',
  'robots',
  'secrets',
  'mcp',
  'instructions',
  'agents',
  'publishing',
  'pageSettings',
  'appSettings',
] as const;
export type SettingPanel = (typeof SETTING_PANELS)[number];

/** A setting's name: `astro:<option path>` for astro.config, `file:<project file>[#<key>]` or `app:<preference>` otherwise. */
export type SettingId = `astro:${string}` | `file:${string}` | `app:${string}`;

/** The most settings a panel declares; the busiest (Config) has about a hundred. */
export const SETTING_EXPOSURES_MAX = 512;

/**
 * Where each setting is edited. astro.config options not named here are Config's (`homeOfAstroOption`); every other
 * setting must be named, or `settingHomeProblems` reports it as having no home.
 */
export const SETTING_HOMES = {
  // astro.config options a dedicated panel owns: Config shows none of them (search links to the home instead).
  'astro:fonts': 'fonts',
  'astro:experimental.fonts': 'fonts',
  'astro:redirects': 'redirects',
  // The environment variables astro.config declares, and the startup check, live with the .env values.
  'astro:env.schema': 'secrets',
  'astro:env.validateSecrets': 'secrets',
  // The sitemap add-on's own options (filter, customPages, changefreq, priority); Config's Add-ons row shows them read-only.
  'astro:integrations.@astrojs/sitemap': 'sitemap',
  // Project files.
  'file:package.json#dependencies': 'packages',
  'file:package.json#devDependencies': 'packages',
  'file:public/_redirects': 'redirects',
  'file:.env': 'secrets',
  'file:.gitignore': 'secrets',
  'file:.mcp.json': 'mcp',
  'file:public/robots.txt': 'robots',
  'file:src/pages/robots.txt.ts': 'robots',
  'file:src/sitemap.settings.json': 'sitemap',
  'file:public/sitemap.xml': 'sitemap',
  'file:.stacki/instructions.json': 'instructions',
  'file:.claude/agents': 'agents',
  'file:.stacki/publish.json': 'publishing',
  'file:.stacki/publish-destinations.json': 'publishing',
  'file:wrangler.jsonc': 'publishing',
  'file:cloudflare.config.ts': 'publishing',
  'file:src/pages': 'pageSettings',
  'file:.stacki/folders.json': 'appSettings',
  'file:.stacki/roles.json': 'appSettings',
  // The interface language is Stacki's own, never the site's languages (`astro:i18n.*`, Config's).
  'app:locale': 'appSettings',
} as const satisfies Readonly<Record<SettingId, Exclude<SettingPanel, 'config'>>>;

/** One panel's setup step that fills another panel's setting while it is still unset. */
export interface SettingPrerequisite {
  readonly setting: SettingId;
  readonly panel: SettingPanel;
}

export const SETTING_PREREQUISITES: readonly SettingPrerequisite[] = [
  // "Set up automatic sitemap" needs a web address; it writes `site` only when astro.config has none.
  { setting: 'astro:site', panel: 'sitemap' },
  // Setting the sitemap up adds `sitemap()`, and Packages' "Switch it on in astro.config" adds a new add-on's entry.
  { setting: 'astro:integrations', panel: 'sitemap' },
  { setting: 'astro:integrations', panel: 'packages' },
  // "Build on each visit" in a site without an adapter adds one ("Add a server adapter"); it never switches or removes one.
  { setting: 'astro:adapter', panel: 'pageSettings' },
];

/** What every panel other than Config edits; Config's exposures are its sections' options (configSections.ts). */
export const PANEL_EXPOSURES: Readonly<Record<Exclude<SettingPanel, 'config'>, readonly SettingId[]>> = {
  fonts: ['astro:fonts', 'astro:experimental.fonts'],
  redirects: ['astro:redirects', 'file:public/_redirects'],
  packages: ['file:package.json#dependencies', 'file:package.json#devDependencies'],
  sitemap: ['astro:integrations.@astrojs/sitemap', 'file:src/sitemap.settings.json', 'file:public/sitemap.xml'],
  robots: ['file:public/robots.txt', 'file:src/pages/robots.txt.ts'],
  secrets: ['file:.env', 'file:.gitignore', 'astro:env.schema', 'astro:env.validateSecrets'],
  mcp: ['file:.mcp.json'],
  instructions: ['file:.stacki/instructions.json'],
  agents: ['file:.claude/agents'],
  publishing: ['file:.stacki/publish.json', 'file:.stacki/publish-destinations.json', 'file:wrangler.jsonc', 'file:cloudflare.config.ts'],
  pageSettings: ['file:src/pages'],
  appSettings: ['file:.stacki/folders.json', 'file:.stacki/roles.json', 'app:locale'],
};

const NAMED_HOMES: ReadonlyMap<string, SettingPanel> = new Map(Object.entries(SETTING_HOMES));

/** The panel a setting is edited in; undefined for a non-astro.config setting the table does not name. */
export function homeOf(setting: SettingId): SettingPanel | undefined {
  assert(setting.length > 0, 'A setting id is never empty');
  const named = NAMED_HOMES.get(setting);
  if (named !== undefined) {
    return named;
  }
  return setting.startsWith('astro:') ? 'config' : undefined;
}

/** The panel an astro.config option (`vite.build.target`) is edited in: Config unless a dedicated panel owns it. */
export function homeOfAstroOption(path: string): SettingPanel {
  assert(path.length > 0, 'An option path is never empty');
  const home = homeOf(`astro:${path}`);
  assert(home !== undefined, 'Every astro.config option has a home');
  return home;
}

/** Whether Config draws an astro.config option itself (the rest are another panel's, linked from its search). */
export function isConfigHomed(path: string): boolean {
  return homeOfAstroOption(path) === 'config';
}

/** What one panel says it edits. */
export interface PanelExposure {
  readonly panel: SettingPanel;
  readonly settings: readonly SettingId[];
}

export type SettingHomeProblem =
  | { readonly kind: 'duplicate'; readonly setting: SettingId; readonly panels: readonly SettingPanel[] }
  | { readonly kind: 'missingHome'; readonly setting: SettingId; readonly panel: SettingPanel }
  | { readonly kind: 'awayFromHome'; readonly setting: SettingId; readonly panel: SettingPanel; readonly home: SettingPanel };

/**
 * Everything wrong with a set of exposures: each setting must be exposed by one panel only, that panel must be its
 * home, and it must have a home at all. Empty when the one-home rule holds.
 */
export function settingHomeProblems(exposures: readonly PanelExposure[]): readonly SettingHomeProblem[] {
  assert(exposures.length <= SETTING_PANELS.length, 'One exposure per panel at most');
  const problems: SettingHomeProblem[] = [];
  const exposedBy = new Map<SettingId, SettingPanel[]>();
  for (const exposure of exposures) {
    assert(exposure.settings.length <= SETTING_EXPOSURES_MAX, `A panel exposes at most ${SETTING_EXPOSURES_MAX} settings`);
    for (const setting of new Set(exposure.settings)) {
      exposedBy.set(setting, [...(exposedBy.get(setting) ?? []), exposure.panel]);
      const home = homeOf(setting);
      if (home === undefined) {
        problems.push({ kind: 'missingHome', setting, panel: exposure.panel });
      } else if (home !== exposure.panel) {
        problems.push({ kind: 'awayFromHome', setting, panel: exposure.panel, home });
      }
    }
  }
  for (const [setting, panels] of exposedBy) {
    if (panels.length > 1) {
      problems.push({ kind: 'duplicate', setting, panels });
    }
  }
  return problems;
}

/** Whether a prerequisite write is allowed: by a panel that is not the setting's home, to a setting that has one. */
export function prerequisiteProblems(prerequisites: readonly SettingPrerequisite[]): readonly SettingPrerequisite[] {
  return prerequisites.filter((each) => {
    const home = homeOf(each.setting);
    return home === undefined || home === each.panel;
  });
}
