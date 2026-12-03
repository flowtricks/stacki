// The small mark beside a page built on each visit, in the Pages panel (Desktop and Studio), and nowhere for a page
// built once: most pages are, so only the exception is marked and the rows stay calm. It sits on the name's line,
// straight after the name (PageNameLine), so the right of the row is left to the row's actions. Its tooltip and its
// accessible name say what it means in plain words ("Built on each visit"); it takes keyboard focus so the tooltip
// can be read without a pointer. The icon is the shared rendering-mode icon (src/ui/renderingModeIcon.tsx).
import type { ReactNode } from 'react';
import type { ScanPage } from '../../../../shared/properties/projectScan';
import { useTranslate } from '../../../lib/i18n/useTranslate';
import { renderingModeIcon } from '../../../ui/renderingModeIcon';
import TipAnchor from '../../../ui/TipAnchor';
import './pageRendering.css';

export function ServerPageMark({ page }: { readonly page: Pick<ScanPage, 'rendering'> }) {
  const translate = useTranslate();
  if (page.rendering !== 'server') {
    return undefined;
  }
  const label = translate('pages.rendering.serverRow');
  return (
    <TipAnchor className="page-server-mark" text={label}>
      <span role="img" aria-label={label} tabIndex={0} data-page-rendering="server">
        {renderingModeIcon('server', 12)}
      </span>
    </TipAnchor>
  );
}

/**
 * A page row's first line: its name, cut with an ellipsis when the row is narrow, then the mark of a page built on
 * each visit. The name gives way, never the mark, so the mark is never pushed out of a narrow panel.
 */
export function PageNameLine({
  page,
  labelClassName,
  children,
}: {
  readonly page: Pick<ScanPage, 'rendering'>;
  readonly labelClassName?: string;
  readonly children: ReactNode;
}) {
  return (
    <span className="page-name-line">
      <span className={labelClassName === undefined ? 'label' : `label ${labelClassName}`}>{children}</span>
      <ServerPageMark page={page} />
    </span>
  );
}
