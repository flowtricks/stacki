// The quiet link at the end of Site settings to Settings > Config, which shows every astro.config option (these
// among them, written through the same planner and the same field rules). It opens Config at its "Site and URLs"
// group, where this screen's first settings are. Shown only where the role may open Config.
import type { ConfigGroupId } from '../../../shared/properties/configOptions/configGroups';
import { useTranslate } from '../../lib/i18n/useTranslate';
import { ArrowRightIcon } from '../../ui/Icons';

export function SiteAllOptions({ onOpen }: { readonly onOpen: (group: ConfigGroupId) => void }) {
  const translate = useTranslate();
  return (
    <button type="button" className="site-all-options" data-site-all-options="" onClick={() => onOpen('site')}>
      {translate('config.allOptions')}
      <ArrowRightIcon size={11} />
    </button>
  );
}
