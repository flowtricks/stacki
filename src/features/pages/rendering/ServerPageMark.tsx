// The small server mark beside a page built on each visit, in the Pages panel (Desktop and Studio) and nowhere for a
// page built once: most pages are, so only the exception is marked. Its tooltip says what it means in plain words.
import type { ScanPage } from '../../../../shared/properties/projectScan';
import { useTranslate } from '../../../lib/i18n/useTranslate';
import { ServerIcon } from '../../../ui/Icons';
import TipAnchor from '../../../ui/TipAnchor';
import './pageRendering.css';

export function ServerPageMark({ page }: { readonly page: Pick<ScanPage, 'rendering'> }) {
  const translate = useTranslate();
  if (page.rendering !== 'server') {
    return undefined;
  }
  const label = translate('pages.rendering.serverRow');
  return (
    <TipAnchor className="page-server-mark" text={`${label}. ${translate('pages.rendering.server.tip')}`}>
      <span role="img" aria-label={label} data-page-rendering="server">
        <ServerIcon size={12} />
      </span>
    </TipAnchor>
  );
}
