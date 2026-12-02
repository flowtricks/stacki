// Desktop's Fonts view: the Fonts feature with Desktop's way to the project (src/ipc/fontsBridge.ts) and what
// the person's role allows. Composed here because features may not import each other.
import { useMemo, useRef } from 'react';
import FontsScreen from '../../features/fonts/FontsScreen';
import { desktopFontsHost } from '../../ipc/fontsBridge';
import { fontsAccessOf, type FontsUndo } from '../../lib/fontsHost';

export function DesktopFonts({
  projectPath,
  code,
  assets,
  record,
  notify,
}: {
  readonly projectPath: string;
  readonly code: boolean;
  readonly assets: boolean;
  readonly record: (step: FontsUndo) => void;
  readonly notify: (message: string) => void;
}) {
  // The app's undo is read when a step is recorded, so the host is not rebuilt on every render.
  const recordRef = useRef(record);
  recordRef.current = record;
  const host = useMemo(
    () => desktopFontsHost({ projectPath, access: fontsAccessOf({ code, assets }), record: (step) => recordRef.current(step) }),
    [projectPath, code, assets],
  );
  return <FontsScreen host={host} notify={notify} />;
}
