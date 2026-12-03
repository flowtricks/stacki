// The project's packages as one-line rows in collapsible sections by purpose: Astro and integrations, Design and UI,
// Fonts, Tools, and Other last (packageSections.ts). Each heading is the app's panel-section heading (a chevron,
// a Central icon, small capitals and a count) with a "?" that says what the group holds. A filter field shows from
// six packages up. Arrow keys move between headings and rows, Home and End jump, Enter or Space opens a package's
// details window (the screen holds it: PackagesScreen.tsx); which sections are open is remembered per project in
// this browser (sectionMemory.ts), as a convenience.
import { useCallback, useEffect, useState, type KeyboardEvent } from 'react';
import type { PackageRow as Row, PackagesState } from '../../../shared/properties/packages/packagesContract';
import type { MessageKey } from '../../lib/i18n/localeContext';
import { useTranslate } from '../../lib/i18n/useTranslate';
import { centralIcon } from '../../ui/central/CentralIcon';
import {
  box as centralBox,
  brush as centralBrush,
  chevronDown as centralChevronDown,
  chevronRight as centralChevronRight,
  font as centralFont,
  plug as centralPlug,
  wand as centralWand,
} from '../../ui/central/centralGeometry';
import { SearchField } from '../../ui/SearchField';
import { PackagesHelp, plain, type HelpTopic } from './helpTopics';
import { LIST_LIMITS, packageSections, sectionOpenByDefault, stopIndex, type Section, type SectionId } from './packageSections';
import { PackageRow, purposeOf } from './PackageRow';
import { readSectionChoices, writeSectionChoices, type SectionChoices } from './sectionMemory';

const OpenIcon = centralIcon(centralChevronDown, 12);
const ClosedIcon = centralIcon(centralChevronRight, 12);

const SECTION_KEYS: Readonly<Record<SectionId, { readonly label: MessageKey; readonly help: HelpTopic; readonly icon: ReturnType<typeof centralIcon> }>> = {
  astro: { label: 'packages.group.astro', help: 'integration', icon: centralIcon(centralPlug, 12) },
  design: { label: 'packages.group.design', help: 'design', icon: centralIcon(centralBrush, 12) },
  fonts: { label: 'packages.group.fonts', help: 'fonts', icon: centralIcon(centralFont, 12) },
  tools: { label: 'packages.group.tools', help: 'tools', icon: centralIcon(centralWand, 12) },
  other: { label: 'packages.group.other', help: 'other', icon: centralIcon(centralBox, 12) },
};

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
  onOpen,
}: {
  readonly state: PackagesState;
  /** Names the project, for the remembered open sections. */
  readonly project: string;
  /** Bumped to open every section and show the first package with a mark (the health detail's Show). */
  readonly reveal: number;
  /** Opens a package's details window. */
  readonly onOpen: (name: string) => void;
}) {
  const translate = useTranslate();
  const [query, setQuery] = useState('');
  const [choices, setChoices] = useState<SectionChoices>(() => readSectionChoices(project));
  const advisories = state.online.advisories;
  const words = useCallback((row: Row): string => purposeOf(translate, row)?.text ?? '', [translate]);
  const sections = packageSections(state.packages, advisories, query, words);
  const searching = query.trim().length > 0;

  useEffect(() => {
    if (reveal === 0) {
      return;
    }
    setChoices({ astro: true, design: true, fonts: true, tools: true, other: true });
    requestAnimationFrame(() => document.querySelector('[data-marked=true]')?.scrollIntoView({ block: 'nearest' }));
  }, [reveal]);

  const isOpen = (section: Section): boolean => searching || (choices[section.id] ?? sectionOpenByDefault(section));
  const toggle = (id: SectionId, current: { readonly open: boolean }): void => {
    const next = { ...choices, [id]: !current.open };
    setChoices(next);
    writeSectionChoices(project, next);
  };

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
        const Icon = keys.icon;
        return (
          <section key={section.id} className="packages-section" data-section={section.id} aria-label={translate(keys.label)}>
            <div className="packages-section-head">
              <button
                type="button"
                className="packages-section-toggle"
                data-nav=""
                aria-expanded={open}
                {...plain('section')}
                onClick={() => toggle(section.id, { open })}
              >
                <span className="packages-section-chevron">{open ? <OpenIcon size={10} /> : <ClosedIcon size={10} />}</span>
                <span className="packages-section-icon" aria-hidden="true">
                  <Icon size={12} />
                </span>
                <span className="packages-section-label">{translate(keys.label)}</span>
                <span className="packages-section-count">{section.rows.length}</span>
              </button>
              <PackagesHelp topic={keys.help} />
            </div>
            {open && section.rows.map(({ row, marks }) => <PackageRow key={row.name} row={row} marks={marks} onOpen={() => onOpen(row.name)} />)}
          </section>
        );
      })}
      {state.packagesMore > 0 && <span className="packages-more">{translate('packages.morePackages', { count: state.packagesMore })}</span>}
    </div>
  );
}
