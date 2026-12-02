// "Where it is used": closed, one line with the count ("Used in 24 places"); opened, the places grouped by file,
// each line number a button that opens the file in the Files panel (when the host has one). The list is a
// bounded page of files with "Show more"; it scrolls inside a box with a stable scrollbar gutter.
import { useState } from 'react';
import { useTranslate } from '../../../lib/i18n/useTranslate';
import { ChevronDownIcon, ChevronRightIcon } from '../../../ui/Icons';
import TipAnchor from '../../../ui/TipAnchor';
import type { CardContext, Family } from './cardContext';
import { USAGE_FILES_PAGE, usageGroups } from './usageGroups';

export function UsageSection({ context, family }: { readonly context: CardContext; readonly family: Family }) {
  const translate = useTranslate();
  const [open, setOpen] = useState(false);
  const [shown, setShown] = useState(USAGE_FILES_PAGE);
  const count = family.uses.length;
  const Chevron = open ? ChevronDownIcon : ChevronRightIcon;
  if (count === 0) {
    return (
      <div className="fonts-detail-row" data-section="usage">
        <span className="fonts-detail-name">{translate('fonts.card.noUses')}</span>
      </div>
    );
  }
  const groups = usageGroups(family.uses);
  const openFile = context.host.openFile;
  return (
    <div className="fonts-usage" data-section="usage">
      <button type="button" className="fonts-disclosure" aria-expanded={open} data-usage-toggle="" onClick={() => setOpen(!open)}>
        <Chevron size={12} />
        {translate('fonts.card.usedInPlaces', { count })}
      </button>
      {open && (
        <div className="fonts-usage-list" data-usage-list="">
          {groups.slice(0, shown).map((group) => (
            <div key={group.file} className="fonts-usage-file" data-usage-file={group.file}>
              <TipAnchor text={group.file} className="fonts-usage-name">
                {group.file.split('/').at(-1)}
              </TipAnchor>
              <span className="fonts-usage-lines">
                {group.lines.map((line) => {
                  const label = translate(line.kind === 'tag' ? 'fonts.card.useTagLine' : 'fonts.card.useCssLine', { line: line.line });
                  return openFile === undefined ? (
                    <span key={`${line.kind}:${line.line}`} className="fonts-usage-line">
                      {label}
                    </span>
                  ) : (
                    <button
                      key={`${line.kind}:${line.line}`}
                      type="button"
                      className="fonts-usage-line"
                      aria-label={translate('fonts.card.openAt', { file: group.file, line: line.line })}
                      onClick={() => openFile(group.file, line.line)}
                    >
                      {label}
                    </button>
                  );
                })}
              </span>
            </div>
          ))}
          {groups.length > shown && (
            <button type="button" className="fonts-more" data-usage-more="" onClick={() => setShown(shown + USAGE_FILES_PAGE)}>
              {translate('fonts.card.showMoreFiles', { count: groups.length - shown })}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
