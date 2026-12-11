// The custom dropdown (Dropdown.tsx) that holds several values: the same trigger, menu, rows, group headings and
// search field, with a check at the end of every chosen row. The closed field says the choice in a few words
// (`summary`), one line with an ellipsis, never chips. Rows toggle while the menu stays open; the new list is handed
// over once, when the menu closes, so a caller that writes through a review (a font's weights) writes once for
// several toggles. A row that cannot change now (the last weight a font keeps) stays listed, its reason in its tip.
// A row may carry a code tag after its name (an OpenType feature's `liga`), highlighted as code. Keys: Enter, Space
// or the arrows open it; arrows move, Enter (or Space without a search field) toggles, Escape or Tab closes. Never
// a native select (AGENTS.md "Dropdowns"). Why a sibling rather than a mode of Dropdown: Dropdown's one-value
// preview and commit rules are woven through its controller, and a second value shape there would make every
// single-value caller pay for it.
import { Fragment, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { KeyboardEvent, ReactNode } from 'react';
import { assert } from '../../shared/core/assert';
import { LIMITS } from '../../shared/core/limits';
import { useTranslate } from '../lib/i18n/useTranslate';
import { CodeInline } from './CodeBlock';
import { foldForSearch, popupBox, useMenuEnd, type DropdownOption } from './Dropdown';
import { CheckIcon, ChevronDownIcon } from './Icons';
import Popup from './Popup';
import { useGrowingSlice } from './growingSlice';
import './dropdownMulti.css';

const OPTION_HEIGHT_PX = 26;
const SEARCH_HEIGHT_PX = 36;
const MENU_HEIGHT_PX_MAX = 320;
/** The rows the menu draws first and adds each time its end comes into reach. */
const MENU_BATCH_ROWS = 200;
const MENU_PADDING_PX = 8;
const POPUP_EDGE_PX = 8;

/** A last row that does something rather than choose (an uploaded font's "Add files"). */
export interface DropdownMultiAction {
  readonly label: string;
  readonly icon?: ReactNode;
  readonly onSelect: () => void;
}

export interface DropdownMultiProps<T> {
  readonly ariaLabel: string;
  readonly values: readonly T[];
  readonly options: readonly DropdownOption<T>[];
  /** The closed field's words for a choice: "Regular, Medium", "3 weights". */
  readonly summary: (values: readonly T[]) => string;
  /** The new choice, once, when the menu closes with a choice different from `values`. */
  readonly onChange: (values: readonly T[]) => void;
  /** Why `value` cannot be toggled while `draft` is the choice; undefined when it can. */
  readonly lockedReason?: ((draft: readonly T[], value: T) => string | undefined) | undefined;
  /** A code tag drawn after a row's name (`liga`); undefined for none. */
  readonly codeOf?: ((value: T) => string | undefined) | undefined;
  /** A search field at the top of the menu that narrows the rows by name, group and keywords. */
  readonly searchable?: boolean | undefined;
  readonly disabled?: boolean | undefined;
  /** The trigger's tip: why it is off, or what it holds. */
  readonly title?: string | undefined;
  readonly className?: string | undefined;
  readonly action?: DropdownMultiAction | undefined;
}

interface MenuBox {
  readonly left: number;
  readonly width: number;
  readonly top: number | undefined;
  readonly bottom: number | undefined;
  readonly maxHeight: number | undefined;
}

/** `values` with `value` added (in the options' order) or taken out. */
export function toggledValues<T>(options: readonly DropdownOption<T>[], values: readonly T[], value: T): readonly T[] {
  assert(
    options.some((option) => Object.is(option.value, value)),
    'toggledValues: the value is one of the options',
  );
  const chosen = values.some((each) => Object.is(each, value));
  const next = chosen ? values.filter((each) => !Object.is(each, value)) : [...values, value];
  const ordered = options.map((option) => option.value).filter((each) => next.some((kept) => Object.is(kept, each)));
  assert(ordered.length === next.length, 'toggledValues: every chosen value is an option');
  return ordered;
}

function sameValues<T>(first: readonly T[], second: readonly T[]): boolean {
  return first.length === second.length && first.every((value) => second.some((each) => Object.is(each, value)));
}

/** The options a search keeps: every one while the search is empty, else those whose words hold it. */
export function matchingOptions<T>(
  options: readonly DropdownOption<T>[],
  query: string,
  codeOf: ((value: T) => string | undefined) | undefined,
): readonly DropdownOption<T>[] {
  const needle = foldForSearch(query.trim());
  if (needle === '') {
    return options;
  }
  const kept = options.filter((option) =>
    foldForSearch(`${option.label} ${option.group ?? ''} ${option.keywords ?? ''} ${codeOf?.(option.value) ?? ''}`).includes(needle),
  );
  assert(kept.length <= options.length, 'matchingOptions: a search only narrows');
  return kept;
}

export default function DropdownMulti<T>(props: DropdownMultiProps<T>) {
  const translate = useTranslate();
  const { values, options } = props;
  assert(options.length <= LIMITS.scanEntriesMax, 'DropdownMulti: option count exceeds limit');
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [draft, setDraftState] = useState<readonly T[]>(values);
  // The popup may hold an older `close`; the draft it hands over is read from here, never from a stale render.
  const draftRef = useRef<readonly T[]>(values);
  const valuesRef = useRef(values);
  valuesRef.current = values;
  const setDraft = (next: readonly T[]): void => {
    draftRef.current = next;
    setDraftState(next);
  };
  const [highlight, setHighlight] = useState(-1);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const searchable = props.searchable === true;
  const visible = matchingOptions(options, query, props.codeOf);
  const slice = useGrowingSlice(query, visible.length, MENU_BATCH_ROWS);
  // The highlighted row is always drawn; the action row after the options does not count as one of them.
  const reached = Math.min(highlight + 1, visible.length);
  const drawn = Math.max(slice.shown, reached);
  const { reveal } = slice;
  useEffect(() => reveal(reached), [reveal, reached]);
  const endRef = useMenuEnd(slice, { searchable });
  const rows = visible.length + (props.action === undefined ? 0 : 1);
  const groups = visible.filter((option, index) => option.group !== undefined && option.group !== visible[index - 1]?.group).length;
  const box = useMenuBox(triggerRef, {
    open,
    rows: options.length + (props.action === undefined ? 0 : 1) + groups,
    searchable,
  });
  const shown = open ? draft : values;
  const openMenu = (): void => {
    setDraft(values);
    setQuery('');
    setHighlight(0);
    setOpen(true);
    if (searchable) {
      window.setTimeout(() => searchRef.current?.focus(), 0);
    }
  };
  const close = (): void => {
    setOpen(false);
    setHighlight(-1);
    if (!sameValues(draftRef.current, valuesRef.current)) {
      props.onChange(draftRef.current);
    }
  };
  const lockedOf = (option: DropdownOption<T>): string | undefined =>
    option.disabled === true ? (option.title ?? '') : props.lockedReason?.(draft, option.value);
  const choose = (index: number): void => {
    const option = visible[index];
    if (option === undefined) {
      if (props.action !== undefined && index === visible.length) {
        // The rows toggled so far are handed over first, so the action never drops them.
        close();
        props.action.onSelect();
      }
      return;
    }
    if (lockedOf(option) === undefined) {
      setDraft(toggledValues(options, draft, option.value));
    }
  };
  const onKey = (event: KeyboardEvent<HTMLElement>): void => {
    if (!open) {
      if (['Enter', ' ', 'ArrowDown', 'ArrowUp'].includes(event.key)) {
        event.preventDefault();
        openMenu();
      }
      return;
    }
    switch (event.key) {
      case 'Escape':
        event.preventDefault();
        close();
        triggerRef.current?.focus();
        return;
      case 'Tab':
        close();
        return;
      case 'ArrowDown':
        event.preventDefault();
        setHighlight(Math.min(highlight + 1, rows - 1));
        return;
      case 'ArrowUp':
        event.preventDefault();
        setHighlight(Math.max(highlight - 1, 0));
        return;
      case 'Enter':
        event.preventDefault();
        choose(highlight);
        return;
      case ' ':
        // In a search field a space is a letter of the search.
        if (!searchable) {
          event.preventDefault();
          choose(highlight);
        }
        return;
      default:
        return;
    }
  };
  return (
    <>
      <button
        type="button"
        ref={triggerRef}
        disabled={props.disabled}
        aria-label={props.ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        data-tooltip={props.title}
        className={`dd-trigger dd-multi ${props.className ?? ''}`}
        onClick={() => (open ? close() : openMenu())}
        onKeyDown={onKey}
      >
        <span className="dd-label">{props.summary(shown)}</span>
        <span className="dd-chevron">
          <ChevronDownIcon size={11} />
        </span>
      </button>
      {box !== undefined && (
        <Popup
          mode="popover"
          open={open}
          anchor={triggerRef.current ?? undefined}
          onClose={close}
          className={`dd-popup${searchable ? ' dd-searchable' : ''}`}
          style={{ ...box, width: 'max-content', minWidth: box.width, maxWidth: window.innerWidth - box.left - POPUP_EDGE_PX }}
        >
          {searchable && (
            <input
              ref={searchRef}
              className="dd-search"
              value={query}
              placeholder={translate('ui.search')}
              aria-label={translate('ui.search')}
              spellCheck={false}
              onChange={(event) => {
                setQuery(event.target.value);
                setHighlight(0);
              }}
              onKeyDown={onKey}
            />
          )}
          <div className="dd-list" role="listbox" aria-multiselectable="true" aria-label={props.ariaLabel} onMouseLeave={() => setHighlight(-1)}>
            {visible.slice(0, drawn).map((option, index) => {
              const chosen = draft.some((each) => Object.is(each, option.value));
              const locked = lockedOf(option);
              const code = props.codeOf?.(option.value);
              return (
                <Fragment key={String(option.value)}>
                  {option.group !== undefined && option.group !== visible[index - 1]?.group && <div className="dd-group-label">{option.group}</div>}
                  <div
                    className={`dd-option${index === highlight ? ' highlight' : ''}${chosen ? ' selected' : ''}${locked === undefined ? '' : ' locked'}`}
                    role="option"
                    aria-selected={chosen}
                    aria-disabled={locked === undefined ? undefined : true}
                    data-tooltip={locked === undefined || locked === '' ? option.title : locked}
                    data-value={String(option.value)}
                    onMouseEnter={() => setHighlight(index)}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => choose(index)}
                  >
                    {option.icon !== undefined && <span className="dd-icon">{option.icon}</span>}
                    <span className="dd-option-label">{option.label}</span>
                    {code !== undefined && <CodeInline text={code} language="css" className="dd-multi-code" />}
                    {option.hint !== undefined && <span className="dd-hint">{option.hint}</span>}
                    <span className="dd-check">{chosen ? <CheckIcon size={11} /> : undefined}</span>
                  </div>
                </Fragment>
              );
            })}
            {drawn < visible.length && <div ref={endRef} aria-hidden="true" />}
            {visible.length === 0 && <div className="dd-empty">{translate('ui.dropdown.noMatch')}</div>}
            {props.action !== undefined && (
              <div
                className={`dd-option dd-multi-action${highlight === visible.length ? ' highlight' : ''}`}
                role="option"
                aria-selected={false}
                onMouseEnter={() => setHighlight(visible.length)}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => choose(visible.length)}
              >
                {props.action.icon !== undefined && <span className="dd-icon">{props.action.icon}</span>}
                <span className="dd-option-label">{props.action.label}</span>
              </div>
            )}
          </div>
        </Popup>
      )}
    </>
  );
}

// Where the menu hangs: under the trigger (above it when there is more room there), never narrower than it, inside the window.
function useMenuBox(
  triggerRef: React.RefObject<HTMLButtonElement>,
  menu: { readonly open: boolean; readonly rows: number; readonly searchable: boolean },
): MenuBox | undefined {
  const [box, setBox] = useState<MenuBox | undefined>(undefined);
  const { open, rows, searchable } = menu;
  useLayoutEffect(() => {
    const trigger = triggerRef.current;
    if (!open || trigger === null) {
      return;
    }
    const rectangle = trigger.getBoundingClientRect();
    const full = rows * OPTION_HEIGHT_PX + MENU_PADDING_PX + (searchable ? SEARCH_HEIGHT_PX : 0);
    const wanted = Math.min(full, MENU_HEIGHT_PX_MAX);
    const width = Math.min(rectangle.width, window.innerWidth - POPUP_EDGE_PX * 2);
    const startLeft = document.documentElement.dir === 'rtl' ? rectangle.right - width : rectangle.left;
    const left = Math.max(POPUP_EDGE_PX, Math.min(startLeft, window.innerWidth - POPUP_EDGE_PX - width));
    assert(width > 0, 'DropdownMulti: the menu has a width');
    const box = popupBox(rectangle, wanted, window.innerHeight);
    // A long list (the OpenType features) scrolls inside the cap rather than growing down the window, as Dropdown's does.
    setBox({ left, width, ...box, maxHeight: full > wanted ? Math.min(box.maxHeight ?? wanted, wanted) : box.maxHeight });
  }, [open, triggerRef, rows, searchable]);
  return box;
}
