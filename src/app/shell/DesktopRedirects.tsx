// Desktop's Redirects view: the feature with Desktop's way to the project (src/ipc/redirectsBridge.ts) and what the
// person's role allows. Composed here because features may not import each other.
import { useMemo, useRef } from 'react';
import RedirectsScreen from '../../features/redirects/RedirectsScreen';
import { desktopRedirectsHost } from '../../ipc/redirectsBridge';
import { redirectsAccessOf } from '../../lib/redirectsHost';
import type { SettingsUndo } from '../../lib/settingsSteps';

export function DesktopRedirects({
  projectPath,
  code,
  record,
  notify,
  openFile,
}: {
  readonly projectPath: string;
  readonly code: boolean;
  readonly record: (step: SettingsUndo) => void;
  readonly notify: (message: string) => void;
  /** Opens a project file in the code window; undefined where the role has no code. */
  readonly openFile: ((file: string) => void) | undefined;
}) {
  // The app's undo and file opener are read when used, so the host is not rebuilt on every render.
  const recordRef = useRef(record);
  recordRef.current = record;
  const openRef = useRef(openFile);
  openRef.current = openFile;
  const canOpen = openFile !== undefined;
  const host = useMemo(
    () =>
      desktopRedirectsHost({
        projectPath,
        access: redirectsAccessOf({ code }),
        record: (step) => recordRef.current(step),
        openFile: canOpen ? (file) => openRef.current?.(file) : undefined,
      }),
    [projectPath, code, canOpen],
  );
  return <RedirectsScreen host={host} notify={notify} />;
}
