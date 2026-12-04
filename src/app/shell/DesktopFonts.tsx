// Desktop's Fonts view: the Fonts feature with Desktop's way to the project (src/ipc/fontsBridge.ts) and what
// the person's role allows. Composed here because features may not import each other.
import { useMemo, useRef } from 'react';
import FontsScreen from '../../features/fonts/FontsScreen';
import { desktopFontsHost } from '../../ipc/fontsBridge';
import { fontsAccessOf, type FontsUndo } from '../../lib/fontsHost';
import { requestSettingsSection } from '../../lib/settingsSections';

export function DesktopFonts({
  projectPath,
  code,
  assets,
  record,
  notify,
  onOpenFile,
}: {
  readonly projectPath: string;
  readonly code: boolean;
  readonly assets: boolean;
  readonly record: (step: FontsUndo) => void;
  readonly notify: (message: string) => void;
  /** Opens a project file in the Files panel; undefined for a role without that panel. */
  readonly onOpenFile: ((file: string) => void) | undefined;
}) {
  // The app's undo is read when a step is recorded, so the host is not rebuilt on every render.
  const recordRef = useRef(record);
  recordRef.current = record;
  const host = useMemo(
    () =>
      desktopFontsHost({
        projectPath,
        access: fontsAccessOf({ code, assets }),
        record: (step) => recordRef.current(step),
        // The Files panel opens a file from its first line: it has no way to jump to a line yet.
        openFile: onOpenFile === undefined ? undefined : (file) => onOpenFile(file),
        // A font package is added where every package is: the Packages screen, beside this one in Settings.
        openPackages: () => requestSettingsSection('packages'),
      }),
    [projectPath, code, assets, onOpenFile],
  );
  return <FontsScreen host={host} notify={notify} />;
}
