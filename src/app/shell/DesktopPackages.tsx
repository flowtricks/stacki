// Desktop's Packages view: the feature with Desktop's way to the project (src/ipc/packagesBridge.ts) and what the
// person's role allows. Composed here because features may not import each other.
import { useMemo, useRef } from 'react';
import PackagesScreen from '../../features/packages/PackagesScreen';
import { desktopPackagesHost } from '../../ipc/packagesBridge';
import { packagesAccessOf, type PackagesUndo } from '../../lib/packagesHost';
import { requestSettingsSection } from '../../lib/settingsSections';
import type { CodeReveal } from '../../lib/codeReveal';

export function DesktopPackages({
  projectPath,
  code,
  record,
  openFile,
}: {
  readonly projectPath: string;
  readonly code: boolean;
  readonly record: (step: PackagesUndo) => void;
  /** Opens a project file in the code window; undefined where the role has no code. */
  readonly openFile: ((file: string, at?: CodeReveal) => void) | undefined;
}) {
  // The app's undo and file opener are read when used, so the host is not rebuilt on every render.
  const recordRef = useRef(record);
  recordRef.current = record;
  const openRef = useRef(openFile);
  openRef.current = openFile;
  const canOpen = openFile !== undefined;
  const host = useMemo(
    () =>
      desktopPackagesHost({
        projectPath,
        access: packagesAccessOf({ code }),
        record: (step) => recordRef.current(step),
        openFile: canOpen ? (file, at) => openRef.current?.(file, at) : undefined,
        openFonts: () => requestSettingsSection('fonts'),
      }),
    [projectPath, code, canOpen],
  );
  return <PackagesScreen host={host} />;
}
