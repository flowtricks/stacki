// Desktop's Redirects view: the feature with Desktop's way to the project (src/ipc/redirectsBridge.ts) and what the
// person's role allows. Composed here because features may not import each other.
import { useMemo, useRef } from 'react';
import RedirectsScreen from '../../features/redirects/RedirectsScreen';
import { desktopRedirectsHost } from '../../ipc/redirectsBridge';
import { requestConfigGroup } from '../../lib/configFocus';
import { redirectsAccessOf } from '../../lib/redirectsHost';
import type { SettingsUndo } from '../../lib/settingsSteps';

export function DesktopRedirects({
  projectPath,
  code,
  record,
  notify,
  openFile,
  config,
  undo,
}: {
  readonly projectPath: string;
  readonly code: boolean;
  readonly record: (step: SettingsUndo) => void;
  readonly notify: (message: string) => void;
  /** Opens a project file in the code window; undefined where the role has no code. */
  readonly openFile: ((file: string) => void) | undefined;
  /** Whether the role may open Settings > Config, where Astro's `build.redirects` lives. */
  readonly config: boolean;
  /** The app's undo, which a Redirects toast's Undo runs so the history stays in step. */
  readonly undo: (() => Promise<void>) | undefined;
}) {
  // The app's undo and file opener are read when used, so the host is not rebuilt on every render.
  const recordRef = useRef(record);
  recordRef.current = record;
  const openRef = useRef(openFile);
  openRef.current = openFile;
  const undoRef = useRef(undo);
  undoRef.current = undo;
  const canUndo = undo !== undefined;
  const canOpen = openFile !== undefined;
  const host = useMemo(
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
  return <RedirectsScreen host={host} notify={notify} />;
}
