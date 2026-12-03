// "Where it is used": closed, one line with the count ("Used in 24 places"); opened, one row per file in aligned
// columns: the file's icon (a page, layout or component by its folder, else the Files panel's icon for its type),
// its name (with the shortest telling folder only when two names are the same), and what the file does with the
// font in plain words ("Loaded here", "Style"). The full path is the row's tip. When the host has a Files panel, a
// row opens the file at the first line that uses the font. The list scrolls inside a box with a stable scrollbar
// gutter and grows as it is scrolled (growingSlice.ts): no "Show more" button. Tab and the arrow keys move along the
// rows; the row with focus keeps it while rows are appended below.
import { useState, type KeyboardEvent, type ReactNode } from 'react';
import { assert } from '../../../../shared/core/assert';
import type { FontUseKind } from '../../../../shared/properties/fonts/fontsContract';
import { useTranslate } from '../../../lib/i18n/useTranslate';
import { FileTypeIcon } from '../../../ui/ElementIcons';
import { ChevronDownIcon, ChevronRightIcon, ElementComponentIcon, LayoutIcon, PagePanelIcon } from '../../../ui/Icons';
import TipAnchor from '../../../ui/TipAnchor';
import type { CardContext, Family } from './cardContext';
import { useGrowingSlice } from './growingSlice';
import { USAGE_SLICE, usageGroups, type UsageGroup } from './usageGroups';
import './usage.css';

/** The icon a row starts with: the Audits panel's page and component icons, the Files panel's icon for any other file. */
function UsageIcon({ group }: { readonly group: UsageGroup }) {
  switch (group.role) {
    case 'page':
      return <PagePanelIcon size={14} />;
    case 'layout':
      return <LayoutIcon size={14} />;
    case 'component':
      return <ElementComponentIcon size={14} />;
    case 'file':
      return <FileTypeIcon name={group.file} />;
    default: {
      const exhaustive: never = group.role;
      return exhaustive;
    }
  }
}

function UsageRow({ group, kinds, onOpen }: { readonly group: UsageGroup; readonly kinds: string; readonly onOpen: (() => void) | undefined }) {
  const translate = useTranslate();
  const cells: ReactNode = (
    <>
      <span className="fonts-usage-icon" aria-hidden="true">
        <UsageIcon group={group} />
      </span>
      <span className="fonts-usage-name">
        <span className="fonts-usage-file-name">{group.name}</span>
        {group.hint !== undefined && <span className="fonts-usage-hint">{group.hint}</span>}
      </span>
      <span className="fonts-usage-kind">{kinds}</span>
    </>
  );
  return (
    <TipAnchor text={group.file} className="fonts-usage-tip">
      {onOpen === undefined ? (
        <span className="fonts-usage-row" data-usage-file={group.file}>
          {cells}
        </span>
      ) : (
        <button
          type="button"
          className="fonts-usage-row"
          data-usage-file={group.file}
          aria-label={translate('fonts.card.openFile', { file: group.file })}
          onClick={onOpen}
        >
          {cells}
        </button>
      )}
    </TipAnchor>
  );
}

export function UsageSection({ context, family }: { readonly context: CardContext; readonly family: Family }) {
  const translate = useTranslate();
  const [open, setOpen] = useState(false);
  const count = family.uses.length;
  const Chevron = open ? ChevronDownIcon : ChevronRightIcon;
  const groups = usageGroups(family.uses);
  assert(groups.length > 0 || count === 0, 'A font with uses has a file that uses it');
  // Hooks run on every render; opening the list again, or another font, starts the slice over.
  const slice = useGrowingSlice(`${family.cssVariable} ${open ? 'open' : 'closed'}`, groups.length, USAGE_SLICE);
  if (count === 0) {
    return (
      <div className="fonts-usage" data-section="usage">
        <span className="fonts-usage-none">{translate('fonts.card.noUses')}</span>
      </div>
    );
  }
  const openFile = context.host.openFile;
  const kindWord = (kind: FontUseKind): string => translate(kind === 'tag' ? 'fonts.card.useTag' : 'fonts.card.useCss');
  return (
    <div className="fonts-usage" data-section="usage">
      <button type="button" className="fonts-disclosure" aria-expanded={open} data-usage-toggle="" onClick={() => setOpen(!open)}>
        <Chevron size={12} className={open ? undefined : 'icon-mirror-rtl'} />
        {translate('fonts.card.usedInPlaces', { count })}
      </button>
      {open && (
        <div className="fonts-usage-list" data-usage-list="" ref={slice.rootRef} onKeyDown={moveAlongRows}>
          {groups.slice(0, slice.shown).map((group) => (
            <UsageRow
              key={group.file}
              group={group}
              kinds={group.kinds.map(kindWord).join(' · ')}
              onOpen={openFile === undefined ? undefined : () => openFile(group.file, group.line)}
            />
          ))}
          {slice.shown < Math.min(groups.length, USAGE_SLICE.rowsMax) && (
            <div className="fonts-usage-sentinel" ref={slice.sentinelRef} aria-hidden="true" data-usage-sentinel="" />
          )}
        </div>
      )}
    </div>
  );
}

/** Up and Down move focus along the rows, as Tab does; reaching the last drawn row brings the next batch into reach. */
function moveAlongRows(event: KeyboardEvent<HTMLDivElement>): void {
  if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') {
    return;
  }
  const rows = [...event.currentTarget.querySelectorAll<HTMLElement>('button.fonts-usage-row')];
  const at = rows.findIndex((row) => row === document.activeElement);
  if (at === -1) {
    return;
  }
  event.preventDefault();
  const next = rows[event.key === 'ArrowDown' ? Math.min(at + 1, rows.length - 1) : Math.max(at - 1, 0)];
  next?.focus();
  next?.scrollIntoView({ block: 'nearest' });
}
