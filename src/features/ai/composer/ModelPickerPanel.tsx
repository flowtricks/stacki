// The full model list: the content of the model menu's "More models" submenu panel, beside that row like
// any submenu, but a compact panel with a fixed search header of its own. Why not plain Menu rows: the
// shared Menu scrolls as a whole, has no header row, and caps its width at 300px; a catalog of hundreds of
// models needs the search and the provider switch to stay put while the list scrolls under them. What it
// draws reuses the menus' language (menu-surface, menu-row, menu-heading, menu-note, the pill's capsule for
// the provider chips, SearchField) and the pure keyboard/scroll model, so it reads as one system.
//
// Focus stays in the search field while the arrows move the highlight (the SlashMenu pattern): rows are
// options with aria-selected, Enter chooses the highlighted one, and a press on a row never takes focus.
// The Menu mounts this content only while its submenu is open, so every opening starts unfiltered, on All.
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type RefCallback } from 'react';
import { assert } from '../../../../shared/core/assert';
import type { ChatOption } from '../../../../shared/properties/ai/chatModel';
import { filterModelChoices, groupModelsByProvider, type ModelChoiceFilter } from '../../../../shared/properties/ai/modelGroups';
import type { Translator } from '../../../lib/i18n/localeContext';
import { CheckIcon } from '../../../ui/Icons';
import { SearchField } from '../../../ui/SearchField';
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
  const [activeId, setActiveId] = useState<string | undefined>(undefined);
  const listElement = useRef<HTMLDivElement | undefined>(undefined);
  const rowRefs = useRef<(HTMLButtonElement | undefined)[]>([]);
  // A callback ref, so absence is undefined here as everywhere (SlashMenu attaches the same way).
  const attachList = useCallback<RefCallback<HTMLDivElement>>((element) => {
    listElement.current = element ?? undefined;
  }, []);

  const groups = groupModelsByProvider(props.choices);
  const providers = groups.flatMap((group) => (group.key === undefined ? [] : [group]));
  // A provider the current catalog no longer has (the agent changed under an open panel) falls back to All.
  const provider = selectedProvider !== undefined && providers.some((group) => group.key === selectedProvider) ? selectedProvider : undefined;
  const filter: ModelChoiceFilter = { provider, query };
  const entries = moreModelEntries(props.model, filterModelChoices(props.choices, filter), props.onPick);
  const activeIndex = (() => {
    const marked = entries.findIndex((entry) => entry.id === activeId);
    return marked >= 0 ? marked : initialIndex(entries);
  })();

  // Opening puts the checked model in view, centred like a long menu opens. The caret is the submenu
  // panel's to place: it focuses the search only when the panel was opened by key or click, not by hover.
  useLayoutEffect(() => {
    const list = listElement.current;
    const checkedRow = list?.querySelector<HTMLElement>('[aria-checked="true"]') ?? undefined;
    if (list !== undefined && checkedRow !== undefined && list.scrollHeight > list.clientHeight) {
      list.scrollTop = revealScrollTop(
        { scrollTop: list.scrollTop, height: list.clientHeight, contentHeight: list.scrollHeight },
        { top: offsetWithinBox(checkedRow, list), height: checkedRow.offsetHeight },
        'center',
      );
    }
    // Once, when the panel mounts: the opening.
  }, []);

  // The highlighted row stays in view as the arrows move through a list longer than the panel.
  useEffect(() => {
    const list = listElement.current;
    const row = activeIndex === undefined ? undefined : rowRefs.current[activeIndex];
    if (list !== undefined && row !== undefined && list.scrollHeight > list.clientHeight) {
      list.scrollTop = revealScrollTop(
        { scrollTop: list.scrollTop, height: list.clientHeight, contentHeight: list.scrollHeight },
        { top: offsetWithinBox(row, list), height: row.offsetHeight },
        'nearest',
      );
    }
  }, [activeIndex]);

  const choose = (entry: MenuItem): void => {
    entry.onSelect();
  };

  const onKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>): void => {
    if (event.altKey || event.ctrlKey || event.metaKey) {
      return;
    }
    switch (event.key) {
      case 'ArrowDown':
      case 'ArrowUp': {
        const next = stepIndex(entries, activeIndex, event.key === 'ArrowDown' ? 1 : -1);
        const entry = next === undefined ? undefined : entries[next];
        if (entry !== undefined) {
          event.preventDefault();
          setActiveId(entry.id);
        }
        return;
      }
      case 'Home':
      case 'End': {
        const next = stepIndex(entries, undefined, event.key === 'Home' ? 1 : -1);
        const entry = next === undefined ? undefined : entries[next];
        if (entry !== undefined) {
          event.preventDefault();
          setActiveId(entry.id);
        }
        return;
      }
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
          onChange={(value) => setQuery(value)}
        />
        {providers.length > 1 && (
          <div className="ai-model-picker-chips" role="radiogroup" aria-label={props.translate('ai.composer.model.provider')}>
            <button
              type="button"
              role="radio"
              aria-checked={provider === undefined}
              className="ai-model-picker-chip"
              onClick={() => setSelectedProvider(undefined)}
            >
              {props.translate('ai.composer.model.allProviders')}
            </button>
            {providers.map((group) => (
              <button
                key={group.key}
                type="button"
                role="radio"
                aria-checked={provider === group.key}
                className="ai-model-picker-chip"
                onClick={() => setSelectedProvider(group.key)}
              >
                {group.heading ?? group.key}
              </button>
            ))}
          </div>
        )}
      </div>
      <div ref={attachList} className="ai-model-picker-body">
        {entries.length === 0 ? (
          <div role="presentation" className="menu-note">
            {props.translate('ai.composer.model.noMatches')}
          </div>
        ) : (
          entries.map((entry, index) => (
            <ListEntry
              key={entry.id}
              entry={entry}
              active={index === activeIndex}
              buttonRef={(element) => {
                rowRefs.current[index] = element ?? undefined;
              }}
              onActive={() => setActiveId(entry.id)}
              onChoose={() => {
                if (entry.kind === 'item') {
                  choose(entry);
                }
              }}
            />
          ))
        )}
      </div>
    </div>
  );
}

interface ListEntryProps {
  readonly entry: ModelPanelEntry;
  readonly active: boolean;
  readonly buttonRef: RefCallback<HTMLButtonElement>;
  readonly onActive: () => void;
  readonly onChoose: () => void;
}

function ListEntry(props: ListEntryProps): React.ReactNode {
  const { entry } = props;
  switch (entry.kind) {
    case 'heading':
      return (
        <div role="presentation" className="menu-heading">
          {entry.label}
        </div>
      );
    case 'divider':
      return <div role="separator" className="menu-divider" />;
    case 'item':
      return (
        <button
          ref={props.buttonRef}
          type="button"
          role="option"
          aria-selected={props.active}
          aria-checked={entry.checked ?? false}
          tabIndex={-1}
          className={props.active ? 'menu-row is-open' : 'menu-row'}
          onMouseEnter={props.onActive}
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
              <span className="menu-label">{entry.label}</span>
            </span>
            {entry.description !== undefined && <span className="menu-description">{entry.description}</span>}
          </span>
          <span className="menu-end">
            {entry.checked === true && (
              <span className="menu-check">
                <CheckIcon size={14} />
              </span>
            )}
          </span>
        </button>
      );
    default: {
      // The panel's entries are built by moreModelEntries below, which makes only items, headings and dividers.
      const exhaustive: never = entry;
      return exhaustive;
    }
  }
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
