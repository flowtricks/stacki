// "Where it's used" in a package's details window (owner, 2026-12-02): tabs by kind of file (Components, Pages,
// Layouts, Config, Scripts, Other; usedInGroups.ts) with their counts, then the tab's files as one-line rows in a box
// that scrolls inside the window (no "Show 34 more"). Each row has the file's icon (the Navigator's component cube, a
// page, the Files panel's own file-type icon through FileTypeIcon, as the Frontmatter manager lists files), its
// shortest unique name (fileNames.ts) and, when the file names the package more than once, how many places. A click
// opens the file in the code window at the first place, centred and banded, with previous and next for the rest
// (src/ui/codeRevealFlash.ts, CodeSpotStepper.tsx); a right-click copies the path. A filter shows for a long list.
import { useState } from 'react';
import type { UseFile } from '../../../shared/properties/packages/packagesContract';
import type { CodeReveal } from '../../lib/codeReveal';
import type { MessageKey } from '../../lib/i18n/localeContext';
import { useTranslate } from '../../lib/i18n/useTranslate';
import { centralIcon } from '../../ui/central/CentralIcon';
import { file as centralFile, layout as centralLayout } from '../../ui/central/centralGeometry';
import { copyText } from '../../ui/copyText';
import { FileTypeIcon } from '../../ui/ElementIcons';
import { reportActionToast, reportErrorToast } from '../../ui/errorNotices';
import { ComponentIcon } from '../../ui/Icons';
import { SearchField } from '../../ui/SearchField';
import { SegmentedTabs } from '../../ui/SegmentedTabs';
import type { FileKind } from './fileNames';
import { HoverTip } from './StatusMark';
import { shownTab, usedInGroups, usedInTabOf, type UsedInFile, type UsedInTab } from './usedInGroups';

const PageIcon = centralIcon(centralFile, 12);
const LayoutIcon = centralIcon(centralLayout, 12);

/** Files listed before a filter field is offered. */
export const FILES_FILTER_FROM = 8;
/** What a person types to filter files or parts. */
export const FILTER_CHARS_MAX = 120;

const TAB_KEYS: Readonly<Record<UsedInTab, MessageKey>> = {
  components: 'packages.details.tab.components',
  pages: 'packages.details.tab.pages',
  layouts: 'packages.details.tab.layouts',
  config: 'packages.details.tab.config',
  scripts: 'packages.details.tab.scripts',
  other: 'packages.details.tab.other',
};

/** Where a file opens: its first place, with the others to step through; its top when it names none. */
export function openAtOf(file: Pick<UseFile, 'spots'>): CodeReveal | undefined {
  const first = file.spots[0];
  return first === undefined ? undefined : { line: first.line, column: first.column, spots: file.spots };
}

export function FileIcon({ kind, path }: { readonly kind: FileKind; readonly path: string }) {
  const name = path.split('/').pop() ?? path;
  switch (kind) {
    case 'component':
      return usedInTabOf({ kind, path }) === 'layouts' ? <LayoutIcon size={12} /> : <ComponentIcon size={12} />;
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

/** One file, one line: icon, the folders that tell it apart (quiet), its name, and its places when several. */
function FileLine({ file, open }: { readonly file: UsedInFile; readonly open: ((path: string, at: CodeReveal | undefined) => void) | undefined }) {
  const translate = useTranslate();
  const copy = (): void => {
    void copyText(file.path).then((result) =>
      result === 'copied' ? reportActionToast(translate('packages.files.copied'), 'success', []) : reportErrorToast(translate('packages.files.copyFailed')),
    );
  };
  const first = file.spots[0];
  const words = (
    <>
      <span className="packages-file-icon">
        <FileIcon kind={file.kind} path={file.path} />
      </span>
      <HoverTip title={file.path} help={translate('packages.files.copyHint')} className="packages-file-name">
        {file.folders !== undefined && <span className="packages-file-folders">{file.folders}/</span>}
        {file.name}
      </HoverTip>
      {file.spots.length > 1 ? (
        <span className="packages-file-places">{translate('packages.details.places', { count: file.spots.length })}</span>
      ) : first !== undefined ? (
        <span className="packages-file-places">{translate('packages.details.line', { line: first.line })}</span>
      ) : undefined}
    </>
  );
  const onContextMenu = (event: { preventDefault: () => void }): void => {
    event.preventDefault();
    copy();
  };
  return open === undefined ? (
    <span className="packages-file-row" data-file={file.path} role="listitem" onContextMenu={onContextMenu}>
      {words}
    </span>
  ) : (
    <button
      type="button"
      className="packages-file-row"
      data-file={file.path}
      data-line={first?.line}
      aria-label={
        first === undefined
          ? translate('packages.files.open', { file: file.path })
          : translate('packages.details.openAt', { file: file.path, line: first.line })
      }
      onClick={() => open(file.path, openAtOf(file))}
      onContextMenu={onContextMenu}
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
  readonly files: readonly UseFile[];
  /** Files beyond the list the host sent. */
  readonly more: number;
  readonly open: ((path: string, at: CodeReveal | undefined) => void) | undefined;
}) {
  const translate = useTranslate();
  const [asked, setAsked] = useState<UsedInTab | undefined>(undefined);
  const [query, setQuery] = useState('');
  const groups = usedInGroups(files, query);
  const tab = shownTab(groups, asked);
  if (tab === undefined) {
    return <span className="packages-uses">{translate('packages.noUse')}</span>;
  }
  const group = groups.find((each) => each.tab === tab);
  return (
    <div className="packages-files" data-files="" data-plain="file">
      <div className="packages-files-bar">
        {groups.length > 1 && (
          <SegmentedTabs
            label={translate('packages.details.tabsLabel')}
            value={tab}
            tabs={groups.map((each) => ({ value: each.tab, label: translate(TAB_KEYS[each.tab]), badge: String(each.count), dim: each.files.length === 0 }))}
            className={{ track: 'packages-files-tabs' }}
            onPick={setAsked}
          />
        )}
        {files.length > FILES_FILTER_FROM && (
          <SearchField
            label={translate('packages.details.filterFiles')}
            value={query}
            clearLabel={translate('packages.add.clear')}
            className="packages-files-filter"
            onChange={(text) => setQuery(text.slice(0, FILTER_CHARS_MAX))}
          />
        )}
      </div>
      <div className="packages-files-list" role={open === undefined ? 'list' : undefined} aria-label={translate(TAB_KEYS[tab])} data-tab={tab}>
        {group === undefined || group.files.length === 0 ? (
          <span className="packages-empty">{translate('packages.details.noMatch')}</span>
        ) : (
          group.files.map((file) => <FileLine key={file.path} file={file} open={open} />)
        )}
      </div>
      {more > 0 && <span className="packages-more">{translate('packages.moreFiles', { count: more })}</span>}
    </div>
  );
}
