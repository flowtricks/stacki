// Studio's notice for sections of the canvas page that failed to render, the same notice as Desktop's
// (vendor/stacki/src/features/preview/sectionFailureNotice.ts): the frame's reports arrive through usePreview.ts, and
// "Open file" opens the failed component in the editor, as a double click on an instance does.
import { useEffect, useRef } from 'react';
import { onSectionFailures } from '../../../vendor/stacki/src/features/preview/sectionFailureBus';
import { createSectionFailureNotice } from '../../../vendor/stacki/src/features/preview/sectionFailureNotice';
import { studioTranslate } from '../../shared/studioTranslate';
import type { OpenFile } from '../project/editorNavigation';

export function useSectionFailureNotice(open: OpenFile | undefined, active: boolean): void {
  const openRef = useRef(open);
  openRef.current = open;
  const canOpen = open !== undefined;
  useEffect(() => {
    if (!active) {
      return undefined;
    }
    const notice = createSectionFailureNotice(studioTranslate, canOpen ? (file) => openRef.current?.(file) : undefined);
    const off = onSectionFailures(notice.report);
    return () => {
      off();
      notice.dismiss();
    };
  }, [active, canOpen]);
}
