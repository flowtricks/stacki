// The files an opened package is used in, as a compact list: each file's icon (the Navigator's component cube, a
// page, or the Files panel's own file-type icon through FileTypeIcon, so no icon table is repeated here) and its
// short name (fileNames.ts), one line with an ellipsis, the full path in the tooltip. A row opens the file in the
// code window; a right-click copies its path. Six show at first, the rest on request; many kinds are grouped.
import { useState } from 'react';
import { useTranslate } from '../../lib/i18n/useTranslate';
import type { MessageKey } from '../../lib/i18n/localeContext';
import { centralIcon } from '../../ui/central/CentralIcon';
import { file as centralFile } from '../../ui/central/centralGeometry';
import { copyText } from '../../ui/copyText';
import { FileTypeIcon } from '../../ui/ElementIcons';
import { reportActionToast, reportErrorToast } from '../../ui/errorNotices';
import { ComponentIcon } from '../../ui/Icons';
import { FILE_KINDS, shortNames, type FileKind, type ShortName } from './fileNames';
import { HoverTip } from './StatusMark';

const PageIcon = centralIcon(centralFile, 12);

/** Rows shown before "Show N more". */
export const FILES_SHOWN = 6;

const KIND_KEYS: Readonly<Record<FileKind, MessageKey>> = {
  component: 'packages.files.components',
  page: 'packages.files.pages',
  code: 'packages.files.code',
  style: 'packages.files.styles',
  content: 'packages.files.content',
  config: 'packages.files.config',
};

export function FileIcon({ kind, name }: { readonly kind: FileKind; readonly name: string }) {
  switch (kind) {
    case 'component':
      return <ComponentIcon size={12} />;
    case 'page':
      return <PageIcon size={12} />;
    case 'code':
    case 'style':
    case 'content':
    case 'config':
      return <FileTypeIcon name={name} size={12} />;
    default: {
      const exhaustive: never = kind;
      return exhaustive;
    }
  }
}

/** One file, one line: icon, the folders that tell it apart (quiet), its name. */
export function FileLine({ file, open }: { readonly file: ShortName; readonly open: ((path: string) => void) | undefined }) {
  const translate = useTranslate();
  const copy = (): void => {
    void copyText(file.path).then((result) =>
      result === 'copied' ? reportActionToast(translate('packages.files.copied'), 'success', []) : reportErrorToast(translate('packages.files.copyFailed')),
    );
  };
  const words = (
    <>
      <span className="packages-file-icon">
        <FileIcon kind={file.kind} name={file.path.split('/').pop() ?? file.name} />
      </span>
      <HoverTip title={file.path} help={translate('packages.files.copyHint')} className="packages-file-name">
        {file.folders !== undefined && <span className="packages-file-folders">{file.folders}/</span>}
        {file.name}
      </HoverTip>
    </>
  );
  return open === undefined ? (
    <span
      className="packages-file-row"
      data-file={file.path}
      onContextMenu={(event) => {
        event.preventDefault();
        copy();
      }}
    >
      {words}
    </span>
  ) : (
    <button
      type="button"
      className="packages-file-row"
      data-file={file.path}
      aria-label={translate('packages.files.open', { file: file.path })}
      onClick={() => open(file.path)}
      onContextMenu={(event) => {
        event.preventDefault();
        copy();
      }}
    >
      {words}
    </button>
  );
}

export function UsedInFiles({
  files,
  more,
  open,
}: {
  readonly files: readonly string[];
  /** Files beyond the list the host sent. */
  readonly more: number;
  readonly open: ((path: string) => void) | undefined;
}) {
  const translate = useTranslate();
  const [all, setAll] = useState(false);
  const names = shortNames(files);
  if (names.length === 0) {
    return undefined;
  }
  const shown = all ? names : names.slice(0, FILES_SHOWN);
  const hidden = names.length - shown.length;
  const kinds = FILE_KINDS.filter((kind) => shown.some((file) => file.kind === kind));
  const grouped = names.length > FILES_SHOWN && kinds.length > 1;
  return (
    <div className="packages-files" data-files="">
      <span className="packages-detail-label">{translate('packages.files.title')}</span>
      {grouped
        ? kinds.map((kind) => (
            <div key={kind} className="packages-file-group" data-kind={kind}>
              <span className="packages-file-group-title">{translate(KIND_KEYS[kind])}</span>
              {shown
                .filter((file) => file.kind === kind)
                .map((file) => (
                  <FileLine key={file.path} file={file} open={open} />
                ))}
            </div>
          ))
        : shown.map((file) => <FileLine key={file.path} file={file} open={open} />)}
      {hidden > 0 && (
        <button type="button" className="site-link packages-files-more" onClick={() => setAll(true)}>
          {translate('packages.files.showMore', { count: hidden })}
        </button>
      )}
      {(all || hidden === 0) && more > 0 && <span className="packages-more">{translate('packages.moreFiles', { count: more })}</span>}
    </div>
  );
}
