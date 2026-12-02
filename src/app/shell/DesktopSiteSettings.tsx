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
import { siteAccessOf, type SiteUndo } from '../../lib/siteSettingsHost';

export function DesktopSiteSettings({
  view,
  projectPath,
  code,
  record,
  notify,
  openFile,
  config,
}: {
  readonly view: 'site' | 'redirects';
  readonly projectPath: string;
  readonly code: boolean;
  readonly record: (step: SiteUndo) => void;
  readonly notify: (message: string) => void;
  /** Opens a project file in the code window; undefined where the role has no code. */
  readonly openFile: ((file: string) => void) | undefined;
  /** Whether the role may open Settings > Config, which Site settings links to. */
  readonly config: boolean;
}) {
  // The app's undo and file opener are read when used, so the hosts are not rebuilt on every render.
  const recordRef = useRef(record);
  recordRef.current = record;
  const openRef = useRef(openFile);
  openRef.current = openFile;
  const canOpen = openFile !== undefined;
  const site = useMemo(
    () =>
      desktopSiteSettingsHost({
        projectPath,
        access: siteAccessOf({ code }),
        record: (step) => recordRef.current(step),
        openFile: canOpen ? (file) => openRef.current?.(file) : undefined,
        openView: (target) => requestSettingsSection(target),
        openConfig: config ? requestConfigGroup : undefined,
      }),
    [projectPath, code, canOpen, config],
  );
  const redirects = useMemo(
    () =>
      desktopRedirectsHost({
        projectPath,
        access: redirectsAccessOf({ code }),
        record: (step) => recordRef.current(step),
        openFile: canOpen ? (file) => openRef.current?.(file) : undefined,
      }),
    [projectPath, code, canOpen],
  );
  return view === 'site' ? <SiteSettingsScreen host={site} notify={notify} /> : <RedirectsScreen host={redirects} notify={notify} />;
}
