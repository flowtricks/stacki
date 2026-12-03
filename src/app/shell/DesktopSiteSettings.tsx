// Desktop's Site and Redirects views: the two features with Desktop's way to the project
// (src/ipc/siteSettingsBridge.ts, src/ipc/redirectsBridge.ts) and what the person's role allows. Composed here
// because features may not import each other.
import { useMemo, useRef } from 'react';
import RedirectsScreen from '../../features/redirects/RedirectsScreen';
import SiteSettingsScreen from '../../features/siteSettings/SiteSettingsScreen';
import { desktopRedirectsHost } from '../../ipc/redirectsBridge';
import { desktopSiteSettingsHost } from '../../ipc/siteSettingsBridge';
import { redirectsAccessOf } from '../../lib/redirectsHost';
import { requestConfigGroup } from '../../lib/configFocus';
import { requestSettingsSection } from '../../lib/settingsSections';
import { useTranslate } from '../../lib/i18n/useTranslate';
import { siteAccessOf, type SiteSettingsHost, type SiteUndo } from '../../lib/siteSettingsHost';
import { desktopSiteHostingHost } from './siteHostingDesktop';
import { desktopSiteIntegrationsHost } from './siteIntegrationsDesktop';
import type { CodeReveal } from '../../lib/codeReveal';

export function DesktopSiteSettings({
  view,
  projectPath,
  code,
  record,
  notify,
  openFile,
  config,
  undo,
}: {
  readonly view: 'site' | 'redirects';
  readonly projectPath: string;
  readonly code: boolean;
  readonly record: (step: SiteUndo) => void;
  readonly notify: (message: string) => void;
  /** Opens a project file in the code window; undefined where the role has no code. */
  readonly openFile: ((file: string, at?: CodeReveal) => void) | undefined;
  /** Whether the role may open Settings > Config, which Site settings links to. */
  readonly config: boolean;
  /** The app's undo, which a Redirects toast's Undo runs. */
  readonly undo: (() => Promise<void>) | undefined;
}) {
  // The app's undo and file opener are read when used, so the hosts are not rebuilt on every render.
  const recordRef = useRef(record);
  recordRef.current = record;
  const openRef = useRef(openFile);
  openRef.current = openFile;
  const notifyRef = useRef(notify);
  notifyRef.current = notify;
  const undoRef = useRef(undo);
  undoRef.current = undo;
  const canUndo = undo !== undefined;
  const canOpen = openFile !== undefined;
  const translate = useTranslate();
  const site = useMemo((): SiteSettingsHost => {
    // A hosting change is written by main outside the site settings service: the screen is told to read again.
    const listeners = new Set<() => void>();
    const base = desktopSiteSettingsHost({
      projectPath,
      access: siteAccessOf({ code }),
      record: (step) => recordRef.current(step),
      openFile: canOpen ? (file) => openRef.current?.(file) : undefined,
      openView: (target) => requestSettingsSection(target),
      openConfig: config ? requestConfigGroup : undefined,
    });
    const hosting = desktopSiteHostingHost({
      projectPath,
      translate,
      record: (step) => recordRef.current(step),
      notify: (message) => notifyRef.current(message),
      changed: () => listeners.forEach((listener) => listener()),
    });
    const integrations = desktopSiteIntegrationsHost({
      projectPath,
      translate,
      record: (step) => recordRef.current(step),
      notify: (message) => notifyRef.current(message),
      changed: () => listeners.forEach((listener) => listener()),
      openFile: canOpen ? (file, at) => openRef.current?.(file, at) : undefined,
    });
    return {
      ...base,
      hosting,
      integrations,
      watch: (changed: () => void) => {
        listeners.add(changed);
        const stop = base.watch(changed);
        return () => {
          listeners.delete(changed);
          stop();
        };
      },
    };
  }, [projectPath, code, canOpen, config, translate]);
  const redirects = useMemo(
    () =>
      desktopRedirectsHost({
        projectPath,
        access: redirectsAccessOf({ code }),
        record: (step) => recordRef.current(step),
        openFile: canOpen ? (file) => openRef.current?.(file) : undefined,
        undo: canUndo ? async () => undoRef.current?.() : undefined,
        // Astro's `build.redirects` lives with the other build options in Config.
        openAstroOptions: config ? () => requestConfigGroup('build') : undefined,
      }),
    [projectPath, code, canOpen, canUndo, config],
  );
  return view === 'site' ? <SiteSettingsScreen host={site} notify={notify} /> : <RedirectsScreen host={redirects} notify={notify} />;
}
