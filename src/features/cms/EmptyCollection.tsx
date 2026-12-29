// The card a collection's items view shows when it has nothing to list: a square icon, a title, one sentence and at
// most one button. The list (RemoteCmsView.tsx) and the table (table/CmsTable.tsx) both draw it from here, so
// switching between them changes nothing about it. Its look is `.remote-cms-empty` in remoteCms.css.
import type { ReactNode } from 'react';
import { useLocale, useTranslate } from '../../lib/i18n/useTranslate';
import { CmsIcon, PlusIcon } from '../../ui/Icons';
import './remoteCms.css';

/** The card itself; the caller owns its words. */
export function ItemsCard(props: { readonly icon: ReactNode; readonly title: string; readonly body: string | undefined; readonly action: ReactNode }) {
  return (
    <div className="props-empty remote-cms-empty">
      <div className="cms-empty-icon" aria-hidden="true">
        {props.icon}
      </div>
      <h3 className="cms-empty-title">{props.title}</h3>
      {props.body !== undefined && <p>{props.body}</p>}
      <div className="cms-empty-action">{props.action}</div>
    </div>
  );
}

/** A collection with no items yet: it offers the first one, where the person may add it. */
export function EmptyCollection(props: { readonly title: string; readonly onCreate: (() => void) | undefined }) {
  const translate = useTranslate();
  const { locale } = useLocale();
  const { onCreate } = props;
  return (
    <ItemsCard
      icon={<CmsIcon size={22} />}
      title={translate('cmsRemote.view.emptyNone', { collection: props.title.toLocaleLowerCase(locale) })}
      // A read-only source offers no first item: its rows come from elsewhere, as its header's tooltip says.
      body={onCreate === undefined ? undefined : translate('cmsRemote.view.emptyFirstBody')}
      action={
        onCreate !== undefined && (
          <button className="primary" onClick={onCreate}>
            <PlusIcon size={12} /> {translate('cmsRemote.view.newItem')}
          </button>
        )
      }
    />
  );
}
