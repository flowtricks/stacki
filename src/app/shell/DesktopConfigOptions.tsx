// Desktop's Config view: the feature with Desktop's way to the project (src/ipc/configOptionsBridge.ts) and what
// the person's role allows. Composed here because features may not import each other.
import { useMemo, useRef } from 'react';
import ConfigOptionsScreen from '../../features/configOptions/ConfigOptionsScreen';
import { desktopConfigOptionsHost } from '../../ipc/configOptionsBridge';
import { configAccessOf, type ConfigUndo } from '../../lib/configOptionsHost';
import { requestSettingsSection } from '../../lib/settingsSections';
import type { CodeReveal } from '../../lib/codeReveal';

export function DesktopConfigOptions({
  projectPath,
  code,
  record,
  notify,
  openFile,
}: {
  readonly projectPath: string;
  readonly code: boolean;
  readonly record: (step: ConfigUndo) => void;
  readonly notify: (message: string) => void;
  /** Opens a project file in the code window, at a line when given; undefined where the role has no code. */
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
      desktopConfigOptionsHost({
        projectPath,
        access: configAccessOf({ code }),
        record: (step) => recordRef.current(step),
        openFile: canOpen ? (file, at) => openRef.current?.(file, at) : undefined,
        openView: (target) => requestSettingsSection(target),
      }),
    [projectPath, code, canOpen],
  );
  return <ConfigOptionsScreen host={host} notify={notify} />;
}
