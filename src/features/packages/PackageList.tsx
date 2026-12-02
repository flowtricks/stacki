// The project's packages as one-line rows in collapsible sections: "Needs attention" first and open, then "Runs your
// website", "Helps build it" and "Not recognized" (packageSections.ts). A filter field shows only for a long list.
// Arrow keys move between section headings and rows, Home and End jump, Enter or Space opens; which sections are
// open is remembered per project in this browser (sectionMemory.ts), as a convenience.
import { useCallback, useEffect, useState, type KeyboardEvent } from 'react';
import type { PackageRow as Row, PackagesState } from '../../../shared/properties/packages/packagesContract';
import { useTranslate } from '../../lib/i18n/useTranslate';
import { centralIcon } from '../../ui/central/CentralIcon';
import { chevronDown as centralChevronDown, chevronRight as centralChevronRight } from '../../ui/central/centralGeometry';
import { SearchField } from '../../ui/SearchField';
import { LIST_LIMITS, packageSections, sectionOpenByDefault, stopIndex, type Section, type SectionId } from './packageSections';
import { PackageRow, purposeOf, type RowActions } from './PackageRow';
import { readSectionChoices, writeSectionChoices, type SectionChoices } from './sectionMemory';
import { HoverTip } from './StatusMark';

export type { RowActions } from './PackageRow';

const OpenIcon = centralIcon(centralChevronDown, 12);
const ClosedIcon = centralIcon(centralChevronRight, 12);

const SECTION_KEYS = {
  attention: { label: 'packages.group.attention', help: 'packages.group.attentionHelp' },
  site: { label: 'packages.group.site', help: 'packages.group.siteHelp' },
  build: { label: 'packages.group.build', help: 'packages.group.buildHelp' },
  unknown: { label: 'packages.group.unknown', help: 'packages.group.unknownHelp' },
} as const;

/** Moves the focus between the list's headings and rows, as a list of buttons does on the keyboard. */
function moveFocus(event: KeyboardEvent<HTMLDivElement>): void {
  const target = event.target;
  if (!(target instanceof HTMLElement) || !target.hasAttribute('data-nav')) {
    return;
  }
  const stops = [...event.currentTarget.querySelectorAll<HTMLElement>('[data-nav]')];
  const index = stops.indexOf(target);
  if (index < 0) {
    return;
  }
  const next = stops[stopIndex(event.key, index, stops.length)];
  if (next !== undefined && next !== target) {
    event.preventDefault();
    next.focus();
  }
}

export function PackageList({
  state,
  project,
  reveal,
  actions,
  look,
}: {
  readonly state: PackagesState;
  /** Names the project, for the remembered open sections. */
  readonly project: string;
  /** Bumped to open and show "Needs attention" (the health detail's Show). */
  readonly reveal: number;
  readonly actions: RowActions;
  readonly look: boolean;
}) {
  const translate = useTranslate();
  const [query, setQuery] = useState('');
  const [choices, setChoices] = useState<SectionChoices>(() => readSectionChoices(project));
  const [openRow, setOpenRow] = useState<string | undefined>(undefined);
  const advisories = state.online.advisories;
  const words = useCallback((row: Row): string => purposeOf(translate, row)?.text ?? '', [translate]);
  const sections = packageSections(state.packages, advisories, query, words);
  const searching = query.trim().length > 0;

  useEffect(() => {
    if (reveal === 0) {
      return;
    }
    setChoices((previous) => ({ ...previous, attention: true }));
    document.querySelector('[data-section=attention]')?.scrollIntoView({ block: 'nearest' });
  }, [reveal]);

  const isOpen = (section: Section): boolean => searching || (choices[section.id] ?? sectionOpenByDefault(section));
  const toggle = (id: SectionId, current: { readonly open: boolean }): void => {
    const next = { ...choices, [id]: !current.open };
    setChoices(next);
    writeSectionChoices(project, next);
  };

  if (state.packages.length === 0) {
    return <span className="packages-empty">{translate(state.manifest === 'read' ? 'packages.none' : 'packages.noManifest')}</span>;
  }
  return (
    <div className="packages-list" onKeyDown={moveFocus}>
      {state.packages.length >= LIST_LIMITS.searchFromRowsMin && (
        <SearchField
          label={translate('packages.list.search')}
          value={query}
          clearLabel={translate('packages.add.clear')}
          className="packages-search"
          onChange={(text) => setQuery(text.slice(0, LIST_LIMITS.queryCharsMax))}
        />
      )}
      {sections.length === 0 && <span className="packages-empty">{translate('packages.list.noMatch')}</span>}
      {sections.map((section) => {
        const open = isOpen(section);
        const keys = SECTION_KEYS[section.id];
        return (
          <section key={section.id} className="packages-section" data-section={section.id} aria-label={translate(keys.label)}>
            <button type="button" className="packages-section-head" data-nav="" aria-expanded={open} onClick={() => toggle(section.id, { open })}>
              {open ? <OpenIcon size={12} /> : <ClosedIcon size={12} />}
              <HoverTip title={translate(keys.help)} className="packages-section-label">
                {translate(keys.label)}
              </HoverTip>
              <span className="packages-section-count">{section.rows.length}</span>
            </button>
            {open &&
              section.rows.map(({ row, marks }) => (
                <PackageRow
                  key={row.name}
                  row={row}
                  marks={marks}
                  advisories={advisories}
                  open={openRow === row.name}
                  onToggle={() => setOpenRow(openRow === row.name ? undefined : row.name)}
                  actions={actions}
                  look={look}
                />
              ))}
          </section>
        );
      })}
      {state.packagesMore > 0 && <span className="packages-more">{translate('packages.morePackages', { count: state.packagesMore })}</span>}
    </div>
  );
}
