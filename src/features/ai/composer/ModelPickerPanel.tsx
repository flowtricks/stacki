// The full model list: the content of the model menu's "More models" submenu panel, beside that row like
// any submenu, but a compact panel with a fixed search header of its own. Why not plain Menu rows: the
// shared Menu scrolls as a whole, has no header row, and caps its width at 300px; a catalog of hundreds of
// models needs the search and the provider switch to stay put while the list scrolls under them. What it
// draws reuses the menus' language (menu-surface, menu-row, menu-heading, menu-note, the pill's capsule for
// the provider chips, SearchField) and the pure keyboard/scroll model, so it reads as one system.
//
// Focus stays in the search field while the arrows move the highlight (the SlashMenu pattern): rows are
// options with aria-selected, which the field names to a screen reader, Enter chooses the highlighted one, and a press
// on a row never takes focus. Typing highlights the first match. The pointer highlights a row only when it moves: rows
// that come to lie under a still pointer, as the list is typed or stepped through, leave the highlight alone.
// The Menu mounts this content only while its submenu is open, so every opening starts unfiltered, on All.
import { useCallback, useId, useLayoutEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type RefCallback } from 'react';
import { assert } from '../../../../shared/core/assert';
import type { ChatOption } from '../../../../shared/properties/ai/chatModel';
import { filterModelChoices, groupModelsByProvider, type ModelChoiceFilter } from '../../../../shared/properties/ai/modelGroups';
import type { Translator } from '../../../lib/i18n/localeContext';
import { CheckIcon } from '../../../ui/Icons';
import { SearchField } from '../../../ui/SearchField';
import { moveWithArrowKey } from '../../../ui/SegmentedControl';
import { initialIndex, revealScrollTop, stepIndex, type MenuDivider, type MenuHeading, type MenuItem } from '../../../ui/menuModel';
import './composer.css';

export interface ModelPickerPanelProps {
  readonly translate: Translator;
  readonly model: ChatOption;
  /** The models behind "More models" (everything past the primary few), in the order the agent sent them. */
  readonly choices: readonly ChatOption['choices'][number][];
  /** Picks a model and closes the menu tree around the panel: the caller owns both. */
  readonly onPick: (optionId: string, value: string) => void;
}

/** The entries the panel draws: a model row, a provider heading or the divider before headingless models. */
export type ModelPanelEntry = MenuItem | MenuHeading | MenuDivider;

export function ModelPickerPanel(props: ModelPickerPanelProps) {
  const [query, setQuery] = useState('');
  const [selectedProvider, setSelectedProvider] = useState<string | undefined>(undefined);
  // The row the arrows or the pointer reached; undefined while the highlight is where the list opened or was filtered to.
  const [activeId, setActiveId] = useState<string | undefined>(undefined);
  const listId = useId();
  const listElement = useRef<HTMLDivElement | undefined>(undefined);
  const rowRefs = useRef<(HTMLButtonElement | undefined)[]>([]);
  const chipRefs = useRef<(HTMLButtonElement | undefined)[]>([]);
  const pointerRests = useRef(false);
  // A callback ref, so absence is undefined here as everywhere (SlashMenu attaches the same way).
  const attachList = useCallback<RefCallback<HTMLDivElement>>((element) => {
    listElement.current = element ?? undefined;
  }, []);

  const groups = groupModelsByProvider(props.choices);
  const providers = groups.flatMap((group) => (group.key === undefined ? [] : [group]));
  // A provider the current catalog no longer has (the agent changed under an open panel) falls back to All.
  const provider = selectedProvider !== undefined && providers.some((group) => group.key === selectedProvider) ? selectedProvider : undefined;
  const chips = [
    { value: ALL_PROVIDERS, label: props.translate('ai.composer.model.allProviders') },
    ...providers.map((group) => ({ value: group.key ?? ALL_PROVIDERS, label: group.heading ?? group.key ?? '' })),
  ];
  const checkedChip = Math.max(
    chips.findIndex((chip) => chip.value === (provider ?? ALL_PROVIDERS)),
    0,
  );
  const filter: ModelChoiceFilter = { provider, query };
  const entries = moreModelEntries(props.model, filterModelChoices(props.choices, filter), props.onPick);
  const firstIndex = stepIndex(entries, undefined, 1);
  const activeIndex = (() => {
    const marked = activeId === undefined ? -1 : entries.findIndex((entry) => entry.id === activeId);
    if (marked >= 0) {
      return marked;
    }
    return query.trim() === '' ? initialIndex(entries) : firstIndex;
  })();

  const reveal = (index: number | undefined, align: 'nearest' | 'center'): void => {
    const list = listElement.current;
    const row = index === undefined ? undefined : rowRefs.current[index];
    if (list === undefined) {
      return;
    }
    if (row === undefined || index === firstIndex) {
      list.scrollTop = 0; // The first row shows with its provider's heading.
      return;
    }
    list.scrollTop = revealScrollTop(
      { scrollTop: list.scrollTop, height: list.clientHeight, contentHeight: list.scrollHeight },
      { top: offsetWithinBox(row, list), height: row.offsetHeight },
      align,
    );
  };

  // Opening, searching and changing provider put the highlighted row in view: the checked model, centred like a long
  // menu opens, or the first match. The caret is the submenu panel's to place: it focuses the search only when the
  // panel was opened by key or click, not by hover.
  useLayoutEffect(() => {
    reveal(activeIndex, 'center');
    // eslint-disable-next-line react-hooks/exhaustive-deps -- a highlight that moves is shown where it moves (moveTo), and the pointer's never scrolls
  }, [query, provider]);

  const search = (value: string): void => {
    pointerRests.current = true;
    setActiveId(undefined);
    setQuery(value);
  };
  const showProvider = (key: string | undefined): void => {
    setActiveId(undefined);
    setSelectedProvider(key);
  };
  const moveTo = (index: number | undefined): void => {
    const entry = index === undefined ? undefined : entries[index];
    if (entry !== undefined) {
      pointerRests.current = true;
      setActiveId(entry.id);
      reveal(index, 'nearest');
    }
  };

  const choose = (entry: MenuItem): void => {
    entry.onSelect();
  };

  const onKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>): void => {
    // Keys that build a character (Japanese, Chinese) belong to the input method: its Enter accepts a word.
    if (event.altKey || event.ctrlKey || event.metaKey || event.nativeEvent.isComposing) {
      return;
    }
    switch (event.key) {
      case 'ArrowDown':
      case 'ArrowUp':
        event.preventDefault();
        moveTo(stepIndex(entries, activeIndex, event.key === 'ArrowDown' ? 1 : -1));
        return;
      case 'Home':
      case 'End':
        // With text in the search they move its caret, as in any field.
        if (query === '') {
          event.preventDefault();
          moveTo(stepIndex(entries, undefined, event.key === 'Home' ? 1 : -1));
        }
        return;
      case 'Tab':
        keepTabInside(event);
        return;
      case 'Enter': {
        // A focused chip activates itself; the panel chooses only from the field or the list.
        const target = event.target;
        if (target instanceof Element && target.tagName === 'BUTTON') {
          return;
        }
        const entry = activeIndex === undefined ? undefined : entries[activeIndex];
        if (entry?.kind === 'item') {
          event.preventDefault();
          choose(entry);
        }
        return;
      }
      default:
        return;
    }
  };

  return (
    <div className="ai-model-picker-inner" onKeyDown={onKeyDown}>
      <div className="ai-model-picker-header">
        <SearchField
          label={props.translate('ai.composer.model.search')}
          placeholder={props.translate('ai.composer.model.search')}
          value={query}
          clearLabel={props.translate('ai.composer.model.clearSearch')}
          suggests={{ listId, activeId: activeIndex === undefined ? undefined : rowId(listId, activeIndex) }}
          onChange={search}
        />
        {providers.length > 1 && (
          <div
            className="ai-model-picker-chips"
            role="radiogroup"
            aria-label={props.translate('ai.composer.model.provider')}
            onKeyDown={(event) => {
              moveWithArrowKey(event, {
                options: chips,
                selectedIndex: checkedChip,
                buttons: chipRefs.current,
                onChange: (value) => showProvider(value === ALL_PROVIDERS ? undefined : value),
                disabled: false,
              });
              // A key the chips took is not also the list's.
              if (event.defaultPrevented) {
                event.stopPropagation();
              }
            }}
          >
            {chips.map((chip, index) => (
              <button
                key={chip.value}
                ref={(element) => {
                  chipRefs.current[index] = element ?? undefined;
                }}
                type="button"
                role="radio"
                aria-checked={index === checkedChip}
                // Roving focus, as a radio group has it: Tab enters on the chosen chip, arrows move.
                tabIndex={index === checkedChip ? 0 : -1}
                className="ai-model-picker-chip"
                onMouseDown={(event) => {
                  // The search takes the focus a press would give the chip, so the person types what to find there.
                  event.preventDefault();
                  event.currentTarget.closest('.ai-model-picker-inner')?.querySelector('input')?.focus({ preventScroll: true });
                }}
                onClick={() => showProvider(chip.value === ALL_PROVIDERS ? undefined : chip.value)}
              >
                {chip.label}
              </button>
            ))}
          </div>
        )}
      </div>
      <div
        ref={attachList}
        id={listId}
        className="ai-model-picker-body"
        role="listbox"
        aria-label={props.translate('ai.composer.moreModels')}
        onWheel={() => {
          pointerRests.current = false;
        }}
      >
        {entries.length === 0 && (
          <div role="presentation" className="menu-note">
            {props.translate('ai.composer.model.noMatches')}
          </div>
        )}
        {sectionsOf(entries).map((section) => (
          <div key={section.id} className="ai-model-picker-group" role="group" aria-label={section.heading}>
            {section.divided && <div role="presentation" className="menu-divider" />}
            {section.heading !== undefined && (
              <div aria-hidden="true" className="menu-heading">
                {section.heading}
              </div>
            )}
            {section.rows.map(({ item, index }) => (
              <ModelRow
                key={item.id}
                id={rowId(listId, index)}
                item={item}
                active={index === activeIndex}
                buttonRef={(element) => {
                  rowRefs.current[index] = element ?? undefined;
                }}
                onPointer={(movement) => {
                  if (movement === 'moved') {
                    pointerRests.current = false;
                  }
                  if (!pointerRests.current) {
                    setActiveId(item.id);
                  }
                }}
                onChoose={() => choose(item)}
              />
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

/** The value of the chip that shows every provider; a provider's own key is never empty (modelGroups.ts). */
const ALL_PROVIDERS = '';

function rowId(listId: string, index: number): string {
  return `${listId}-${index}`;
}

// Tab goes round the search, its clear button and the chosen chip: past them is the page behind the menu.
function keepTabInside(event: ReactKeyboardEvent<HTMLDivElement>): void {
  const stops = [...event.currentTarget.querySelectorAll<HTMLElement>('input, button:not([tabindex="-1"])')];
  const from = stops.findIndex((stop) => stop === event.target);
  const next = stops[(from + (event.shiftKey ? -1 : 1) + stops.length) % stops.length];
  if (next !== undefined) {
    event.preventDefault();
    next.focus();
  }
}

interface ModelSection {
  readonly id: string;
  readonly heading: string | undefined;
  readonly divided: boolean;
  readonly rows: { readonly item: MenuItem; readonly index: number }[];
}

// The entries cut at each heading or divider, so a screen reader is told the provider its row leaves out.
function sectionsOf(entries: readonly ModelPanelEntry[]): readonly ModelSection[] {
  const sections: ModelSection[] = [];
  for (const [index, entry] of entries.entries()) {
    if (entry.kind === 'item') {
      const open = sections.at(-1);
      if (open === undefined) {
        sections.push({ id: 'more-models', heading: undefined, divided: false, rows: [{ item: entry, index }] });
      } else {
        open.rows.push({ item: entry, index });
      }
    } else {
      sections.push({ id: entry.id, heading: entry.kind === 'heading' ? entry.label : undefined, divided: entry.kind === 'divider', rows: [] });
    }
  }
  return sections;
}

interface ModelRowProps {
  readonly id: string;
  readonly item: MenuItem;
  readonly active: boolean;
  readonly buttonRef: RefCallback<HTMLButtonElement>;
  /** The pointer moved on the row, or the row and the pointer met (which a list that scrolls does too). */
  readonly onPointer: (movement: 'moved' | 'met') => void;
  readonly onChoose: () => void;
}

function ModelRow(props: ModelRowProps): React.ReactNode {
  const { item } = props;
  return (
    <button
      ref={props.buttonRef}
      id={props.id}
      type="button"
      role="option"
      aria-selected={props.active}
      aria-checked={item.checked ?? false}
      tabIndex={-1}
      className={props.active ? 'menu-row is-open' : 'menu-row'}
      onMouseEnter={() => props.onPointer('met')}
      onMouseMove={() => props.onPointer('moved')}
      onMouseDown={(event) => {
        // The search keeps focus, as in the slash menu: a press on a row chooses, it does not move the caret.
        event.preventDefault();
      }}
      onClick={(event) => {
        event.stopPropagation();
        props.onChoose();
      }}
    >
      <span className="menu-text">
        <span className="menu-title">
          <span className="menu-label">{item.label}</span>
        </span>
        {item.description !== undefined && <span className="menu-description">{item.description}</span>}
      </span>
      <span className="menu-end">
        {item.checked === true && (
          <span className="menu-check">
            <CheckIcon size={14} />
          </span>
        )}
      </span>
    </button>
  );
}

/**
 * The panel's rows for the choices it was given (already filtered): a heading over each provider's models,
 * each row named without the provider. An agent whose values name no provider gets the plain list, as before. The
 * body scrolls and opens on the checked model; the keyboard steps over headings. Every kept model is listed: the
 * catalog is the person's own (AGENTS.md rule 11).
 */
export function moreModelEntries(
  model: ChatOption,
  choices: readonly ChatOption['choices'][number][],
  pick: (optionId: string, value: string) => void,
): readonly ModelPanelEntry[] {
  const entries: ModelPanelEntry[] = [];
  for (const [index, group] of groupModelsByProvider(choices).entries()) {
    if (group.heading !== undefined) {
      entries.push({ kind: 'heading', id: `more-heading:${group.key ?? ''}`, label: group.heading });
    } else if (index > 0) {
      // Models with no provider, after some that have one: set apart so they do not read as the last provider's.
      entries.push({ kind: 'divider', id: 'more-divider' });
    }
    for (const row of group.models) {
      entries.push({
        kind: 'item',
        id: `more:${row.value}`,
        label: row.label,
        checked: row.value === model.currentValue,
        onSelect: () => pick(model.id, row.value),
      });
    }
  }
  assert(entries.length === 0 || entries[0]?.kind !== 'divider', 'moreModelEntries: a divider never opens the list');
  return entries;
}

// The row's top in the box's content, from layout offsets: the panel scales in as it opens (popup.css), so a box
// read through getBoundingClientRect then is a few percent short, and deep in a long list that is hundreds of pixels.
function offsetWithinBox(row: HTMLElement, box: HTMLElement): number {
  let top = 0;
  let element: Element | undefined = row;
  while (element instanceof HTMLElement && element !== box) {
    top += element.offsetTop;
    element = element.offsetParent ?? undefined;
  }
  if (element === box) {
    return top;
  }
  return row.getBoundingClientRect().top - box.getBoundingClientRect().top + box.scrollTop;
}
