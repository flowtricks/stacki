// A REST API source's menu in its table's header: Edit connection… (the Add source step again, filled in from the
// config; the key shows only as "Saved in .env", with Replace) and Remove source… (the files it changes first, and
// two choices, both off: also delete the key from `.env`, also delete the saved copy). Desktop only, and only for a
// role that may change the CMS's sources.
import { useState } from 'react';
import { canChangeSources } from '../../../../../shared/properties/cmsSources/sourcePermissions';
import { useTranslate } from '../../../../lib/i18n/useTranslate';
import { useCurrentRole } from '../../../../lib/useCurrentRole';
import MoreMenu from '../../../../ui/MoreMenu';
import { EditRestDialog } from './EditRestDialog';
import { RemoveRestSourceDialog } from './RemoveRestSourceDialog';
import { restSourcesAvailable } from './restBridge';

export function RestSourceMenu(props: { readonly projectPath: string; readonly collection: string }) {
  const translate = useTranslate();
  const role = useCurrentRole();
  const [open, setOpen] = useState<'edit' | 'remove' | undefined>(undefined);
  if (!restSourcesAvailable() || !canChangeSources(role)) {
    return undefined;
  }
  return (
    <>
      <MoreMenu
        className="cms-source-more"
        title={translate('cmsRest.menu.more')}
        items={[
          { label: translate('cmsRest.menu.edit'), onSelect: () => setOpen('edit') },
          { label: translate('cmsRest.menu.remove'), danger: true, onSelect: () => setOpen('remove') },
        ]}
      />
      {open === 'edit' && <EditRestDialog projectPath={props.projectPath} collection={props.collection} onClose={() => setOpen(undefined)} />}
      {open === 'remove' && <RemoveRestSourceDialog projectPath={props.projectPath} collection={props.collection} onClose={() => setOpen(undefined)} />}
    </>
  );
}
