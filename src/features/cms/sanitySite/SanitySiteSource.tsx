// A site that already uses Sanity, in the CMS panel before it is connected: its row among the connections, and
// in the panel's place when opened, its collections (the schema's document types) and each one's fields, read
// from the site's own files (electron/content/sanitySite.ts). Nothing here asks for a login: the first row says
// the content needs one and opens Sanity's sign-in only when clicked. A saved Sanity connection wins, and this
// row hides itself, because the connected browser shows the same collections with their content.
import { useCallback, useState, type ReactNode } from 'react';
// The panel's counted-row and logo styles, which the connected browser also uses.
import '../remoteCms.css';
import './sanitySite.css';
import { usePanelData } from '../../../lib/usePanelData';
import { useTranslate } from '../../../lib/i18n/useTranslate';
import type { Translator } from '../../../lib/i18n/localeContext';
import { cmsTransport } from '../../../ipc/editorEnvironment';
import { listCmsConnections } from '../../../ipc/cmsConnectionsBridge';
import { ChevronRightIcon, CmsIcon, SanityIcon } from '../../../ui/Icons';
import { FileTypeIcon } from '../../../ui/ElementIcons';
import { PanelHeader } from '../../../ui/PanelHeader';
import { SkeletonRows } from '../../../ui/Skeleton';
import type { SanitySite, SanitySiteField, SanitySiteType, SanitySiteUnread } from '../../../../shared/properties/sanitySite';
import type { DetectedCmsSource } from '../CmsPanel';
import { labelize } from '../cmsSchema';
import { fieldTypeOf } from '../remoteFieldTypes';
import { SanityTypeIcon } from '../SanityTypeIcon';
import { sanitySiteCache } from './sanitySiteCache';
import { readSanitySite } from './sanitySiteBridge';

/** The host's Sanity sign-in (Desktop's ConnectSanity popup): it calls `close` when it ends, connected or not. */
export type ConnectSanityRender = (input: { readonly projectPath: string; readonly close: () => void }) => ReactNode;

/** The row's props: what CmsPanel hands its detected source's row (DetectedCmsSource). */
export type SanitySiteRowProps = Parameters<DetectedCmsSource['row']>[0];
/** The browser's props: what CmsPanel hands its detected source's browser, and how the host connects and opens files. */
export type SanitySiteBrowserProps = Parameters<DetectedCmsSource['browser']>[0] & {
  readonly connect: ConnectSanityRender;
  readonly onOpenFile: ((path: string) => void) | undefined;
};

// The detection as last read: the cache the app filled after the project opened (panelPrefetch.ts), so the row is
// there in the panel's first frame, read again in place on each open and when the project's content changes.
function useSanitySite(projectPath: string): SanitySite | undefined {
  const read = useCallback(() => readSanitySite(projectPath), [projectPath]);
  const { state } = usePanelData(sanitySiteCache, projectPath, read, cmsTransport.onCmsChanged);
  switch (state.kind) {
    case 'ready':
      return state.value;
    case 'loading':
      return undefined;
    case 'error':
      // Detection is a convenience: a failed read shows nothing detected, as for a site without Sanity.
      return { kind: 'none' };
    default: {
      const exhaustive: never = state;
      return exhaustive;
    }
  }
}

export function SanitySiteRow(props: SanitySiteRowProps) {
  const translate = useTranslate();
  const site = useSanitySite(props.projectPath);
  if (site?.kind !== 'detected') {
    return undefined;
  }
  if (props.connections.some((connection) => connection.kind === 'sanity')) {
    return undefined;
  }
  return (
    <div className="cms-collection sanity-site-row" onClick={props.onOpen} data-tooltip={translate('cmsConnections.site.rowHint')}>
      <SanityIcon size={14} />
      {/* i18n-ignore: Sanity is a product name. */}
      <span className="cms-collection-name">Sanity</span>
      <span className="badge">{translate('cmsConnections.site.notConnected')}</span>
      <span className="cms-collection-end">
        <span className="cms-collection-chevron">
          <ChevronRightIcon size={10} />
        </span>
      </span>
    </div>
  );
}

export function SanitySiteBrowser(props: SanitySiteBrowserProps) {
  const translate = useTranslate();
  const site = useSanitySite(props.projectPath);
  const [connecting, setConnecting] = useState(false);
  const { projectPath, onConnected } = props;
  // The sign-in ends with a saved connection or without one; only a saved one leaves this view.
  const closeConnect = useCallback(() => {
    setConnecting(false);
    void listCmsConnections(projectPath).then(
      (list) => {
        if (list.connections.some((connection) => connection.kind === 'sanity')) {
          onConnected();
        }
      },
      () => undefined,
    );
  }, [projectPath, onConnected]);
  return (
    <div className="panel-section grow">
      <PanelHeader
        back={{ label: translate('cmsRemote.collection.allCollections'), onBack: props.onClose }}
        lead={
          <span className="remote-cms-logo">
            <SanityIcon size={14} />
          </span>
        }
        // i18n-ignore: Sanity is a product name.
        title="Sanity"
        titleHint={site?.kind === 'detected' ? projectHint(site, translate) : undefined}
      />
      <div className="panel-body sanity-site">
        <div className="cms-collection sanity-site-connect" onClick={() => setConnecting(true)} data-tooltip={translate('cmsConnections.site.connectHint')}>
          <SanityIcon size={14} />
          <span className="cms-collection-name">{translate('cmsConnections.site.connect')}</span>
        </div>
        {site === undefined ? <SkeletonRows count={4} /> : <SiteContents site={site} onOpenFile={props.onOpenFile} />}
      </div>
      {connecting && props.connect({ projectPath, close: closeConnect })}
    </div>
  );
}

function SiteContents(props: { readonly site: SanitySite; readonly onOpenFile: ((path: string) => void) | undefined }) {
  const translate = useTranslate();
  const [open, setOpen] = useState<ReadonlySet<string>>(() => new Set());
  if (props.site.kind === 'none') {
    return <p className="sanity-site-empty">{translate('cmsConnections.site.empty')}</p>;
  }
  const { types, unread } = props.site;
  const toggle = (name: string) => {
    const next = new Set(open);
    if (next.has(name)) {
      next.delete(name);
    } else {
      next.add(name);
    }
    setOpen(next);
  };
  return (
    <>
      {types.length === 0 && unread.length === 0 && <p className="sanity-site-empty">{translate('cmsConnections.site.empty')}</p>}
      {types.map((type) => (
        <TypeRows key={type.name} type={type} open={open.has(type.name)} onToggle={() => toggle(type.name)} />
      ))}
      {unread.map((entry) => (
        <UnreadRow key={`${entry.problem}:${entry.file}`} entry={entry} onOpenFile={props.onOpenFile} />
      ))}
    </>
  );
}

// A collection, and its fields under it while it is open: each field's kind is its icon and the word at its end.
function TypeRows(props: { readonly type: SanitySiteType; readonly open: boolean; readonly onToggle: () => void }) {
  const translate = useTranslate();
  const { type } = props;
  return (
    <>
      <div className={`cms-collection is-counted sanity-site-type ${props.open ? 'is-open' : ''}`} onClick={props.onToggle} aria-expanded={props.open}>
        <SanityTypeIcon symbol={type.icon} size={14} />
        <span className="cms-collection-label">
          <span className="cms-collection-name">{type.title === '' ? labelize(type.name) : type.title}</span>
          {/* Fields all built in code have no count to give: "0 fields" would say there are none. */}
          {type.fieldsInCode.kind !== 'all' && (
            <span className="cms-collection-count">{translate('cmsConnections.site.fieldCount', { count: type.fields.length })}</span>
          )}
        </span>
        <span className="cms-collection-end">
          <span className="cms-collection-chevron">
            <ChevronRightIcon size={10} />
          </span>
        </span>
      </div>
      {props.open && (
        <div className="sanity-site-fields">
          {type.fields.map((field) => (
            <FieldRow key={field.name} field={field} />
          ))}
          <FieldsInCodeRow type={type} />
        </div>
      )}
    </>
  );
}

function FieldRow({ field }: { readonly field: SanitySiteField }) {
  const translate = useTranslate();
  const look = field.type === undefined ? undefined : fieldTypeOf(field.type);
  const Icon = look?.icon ?? CmsIcon;
  const kind = look === undefined ? translate('cmsConnections.site.kindInCode') : translate(look.labelKey);
  return (
    <div className="sanity-site-field" data-tooltip={field.name}>
      <Icon size={14} />
      <span className="sanity-site-field-name">{field.title === '' ? labelize(field.name) : field.title}</span>
      <span className="sanity-site-field-kind">{kind}</span>
    </div>
  );
}

// Fields the schema builds with code, which only a connection's content shows: said in the list, explained in the tip.
function FieldsInCodeRow({ type }: { readonly type: SanitySiteType }) {
  const translate = useTranslate();
  const code = type.fieldsInCode;
  switch (code.kind) {
    case 'none':
      return type.fields.length === 0 ? <div className="sanity-site-field is-muted">{translate('cmsConnections.site.noFields')}</div> : undefined;
    case 'some':
    case 'all':
      return (
        <div className="sanity-site-field is-muted" data-tooltip={translate('cmsConnections.site.fieldsInCodeHint')}>
          <CmsIcon size={14} />
          <span className="sanity-site-field-name">
            {code.kind === 'all' ? translate('cmsConnections.site.fieldsInCodeAll') : translate('cmsConnections.site.fieldsInCodeSome', { count: code.count })}
          </span>
        </div>
      );
    default: {
      const exhaustive: never = code;
      return exhaustive;
    }
  }
}

// A schema file the static read could not read fully: its path, "Not read", and why in the tip; it opens in the code view.
function UnreadRow(props: { readonly entry: SanitySiteUnread; readonly onOpenFile: ((path: string) => void) | undefined }) {
  const translate = useTranslate();
  const { entry, onOpenFile } = props;
  return (
    <div
      className={`cms-collection sanity-site-unread ${onOpenFile === undefined ? 'is-static' : ''}`}
      onClick={onOpenFile === undefined ? undefined : () => onOpenFile(entry.file)}
      data-tooltip={unreadReason(entry, translate)}
    >
      <FileTypeIcon name={entry.file} />
      <span className="cms-collection-name">{entry.file}</span>
      <span className="badge">{translate('cmsConnections.site.unread')}</span>
    </div>
  );
}

function unreadReason(entry: SanitySiteUnread, translate: Translator): string {
  switch (entry.problem) {
    case 'type-without-name':
      return translate('cmsConnections.site.unreadTypeWithoutName', { count: entry.count });
    case 'no-define-type':
      return translate('cmsConnections.site.unreadNoDefineType');
    default: {
      const exhaustive: never = entry;
      return exhaustive;
    }
  }
}

// The project and dataset the site names, for the title's tip; nothing when it names no project.
function projectHint(site: Extract<SanitySite, { readonly kind: 'detected' }>, translate: Translator): string | undefined {
  if (site.projectId === undefined) {
    return undefined;
  }
  return site.dataset === undefined
    ? translate('cmsConnections.site.project', { projectId: site.projectId })
    : translate('cmsConnections.site.projectDataset', { projectId: site.projectId, dataset: site.dataset });
}
