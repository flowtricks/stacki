// Desktop's notice for sections of the canvas page that failed to render (src/features/preview/sectionFailureNotice.ts):
// the frame's reports arrive through the canvas (sectionFailureBus.ts), and "Open file" opens the failed component in
// the code window, the same way an audit finding or a setting opens its file.
import { useEffect, useRef } from 'react';
import { useTranslate } from '../../lib/i18n/useTranslate';
import { onSectionFailures } from '../../features/preview/sectionFailureBus';
import { createSectionFailureNotice } from '../../features/preview/sectionFailureNotice';

export function useSectionFailureNotice(openProjectFile: (rel: string) => Promise<void>): void {
  const translate = useTranslate();
  const openRef = useRef(openProjectFile);
  openRef.current = openProjectFile;
  useEffect(() => {
    const notice = createSectionFailureNotice(translate, (file) => void openRef.current(file));
    const off = onSectionFailures(notice.report);
    return () => {
      off();
      notice.dismiss();
    };
  }, [translate]);
}
