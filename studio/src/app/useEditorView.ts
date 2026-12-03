import { isMobileEditor } from './mobileEditor';
import type { CmsSelection } from '../features/cms/CmsWorkspace';
import { useStudioRole } from '../features/roles/useEditorRole';
import { canStudioPanel } from '../features/roles/roleStore';
import { can } from '../../vendor/stacki/shared/properties/projectRoles';
import { useEffect, useRef, useState } from 'react';
import { onAssetRequest, type AssetRequest } from '../../vendor/stacki/src/ui/assetPick';
import { followComponentPicks } from '../../vendor/stacki/src/ui/componentPick';
import type { PreviewDevice } from '../../vendor/stacki/src/features/preview/PreviewToolbar';
import type { Panel } from './EditorRail';
import { usePreviewDimensions } from '../../vendor/stacki/src/features/preview/usePreviewSizing';
import type { VariableSelection } from '../../vendor/stacki/src/ipc/variablesBridge';

// Editor chrome belongs to the app; source document connections switch independently.
export function useEditorView() {
  const studioRole = useStudioRole();
  // The editing mode the editor's other parts read: Client mode without `page:layout`.
  const role = can(studioRole, 'page:layout') ? ('admin' as const) : ('client' as const);
  const [cms, setCms] = useState<CmsSelection>();
  const dimensions = usePreviewDimensions();
  const [device, setDevice] = useState<PreviewDevice>('desktop');
  const [panel, setPanel] = useState<Panel | undefined>(() => (isMobileEditor() ? undefined : 'navigator'));
  const [tab, setTab] = useState<'style' | 'settings'>('settings');
  const [pick, setPick] = useState<AssetRequest>();
  const [variable, setVariable] = useState<VariableSelection>();
  const previous = useRef<Panel | undefined>('navigator');
  // An overlay pick (a CMS entry's image) is answered in a pop-up: the panels stay put.
  const overlay = useRef(false);
  useEffect(
    () =>
      onAssetRequest((request) => {
        setPick(request);
        const opened = request !== undefined;
        if (opened) {
          overlay.current = request.presentation === 'overlay';
        }
        if (overlay.current) {
          return;
        }
        setPanel((current) => {
          if (opened) {
            previous.current = current;
            return 'assets';
          }
          return previous.current;
        });
      }),
    [],
  );
  // A Switch component… from the page's frontmatter opens the Components panel to choose; a pick or a Cancel goes back
  // to the panel that was open, and leaving the panel for another ends it there (src/ui/componentPick.ts).
  useEffect(() => followComponentPicks<Panel | undefined>('components', setPanel), []);
  return {
    role,
    studioRole,
    // The device buttons are on the canvas bar: without it the canvas is the ordinary fluid one.
    device: studioRole.editorOff.has('canvasBar') ? ('desktop' as const) : device,
    setDevice,
    // A device an app asks for: a pick, as the toolbar's button is (usePreviewSizing DesktopPick).
    pickDevice: (next: PreviewDevice) => {
      if (next === 'desktop') {
        dimensions.setDesktopPick('asked');
      }
      setDevice(next);
    },
    panel: canStudioPanel(studioRole, panel) ? panel : can(studioRole, 'panel:navigator') ? ('navigator' as const) : undefined,
    setPanel,
    tab: can(studioRole, 'panel:style') ? tab : ('settings' as const),
    setTab,
    pick,
    dimensions,
    cms,
    setCms,
    variable: can(studioRole, 'panel:variables') ? variable : undefined,
    setVariable,
  };
}
