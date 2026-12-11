// A choice of several from a list, in one field: the chosen ones as chips
// inside it, typing after them to filter the menu, and the chevron that opens
// the menu, pinned to the end of the last line of chips (multiSelect.css), so
// the field never grows a line that holds only the chevron. Each chip has its
// own remove; there is no clear-all. The menu is Dropdown's (dropdown.css): it
// lists every option, checks the chosen ones at the end of the row, and keeps
// them chosen as more are picked. Backspace in an empty box takes the last
// chip off; Enter picks the highlighted option, or, where the caller accepts
// free values, what was typed. Never a native select (AGENTS.md "Dropdowns").

import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import Popup from './Popup';
import { useGrowingSlice } from './growingSlice';
import { popupBox, POPUP_GAP, type DropdownOption } from './Dropdown';
import { CheckIcon, ChevronDownIcon, CloseIcon } from './Icons';
import { assert } from '../../shared/core/assert';
import { LIMITS } from '../../shared/core/limits';
import './multiSelect.css';
import { useTranslate } from '../lib/i18n/useTranslate';

const OPTION_HEIGHT_PX = 26;
const MENU_HEIGHT_PX_MAX = 320;
/** The rows the menu draws first and adds each time its end comes into reach. */
const MENU_BATCH_ROWS = 200;
const MENU_PADDING_PX = 8;
const POPUP_EDGE_PX = 8;

export interface MultiSelectProps<T> {
  readonly ariaLabel: string;
  readonly values: readonly T[];
  readonly options: readonly DropdownOption<T>[];
  readonly onChange: (values: readonly T[]) => void;
  readonly placeholder?: string | undefined;
  /** What typed text adds when no option matches it; absent, only options can be chosen. */
  readonly valueOfText?: ((text: string) => T | undefined) | undefined;
  /** A chip's words for a value; the option's label by default. */
  readonly labelOf?: ((value: T) => string) | undefined;
  /** The most values that can be chosen. */
  readonly valuesMax?: number | undefined;
  /**
   * A first row in the menu that chooses every option the filter shows (or, when all are chosen, takes them off):
   * for a list picked from in bulk, robots.txt's pages.
   */
  readonly selectAll?: boolean | undefined;
}

export default function MultiSelect<T>(props: MultiSelectProps<T>) {
  const translate = useTranslate();
  const { values, options, onChange } = props;
  assert(options.length <= LIMITS.scanEntriesMax, 'MultiSelect: option count exceeds limit');
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [highlight, setHighlight] = useState(0);
  const fieldRef = useRef<HTMLDivElement>(null);
  const menuId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const needle = query.trim().toLowerCase();
  const visible = needle === '' ? options : options.filter((option) => option.label.toLowerCase().includes(needle));
  const chosen = (value: T): boolean => values.some((current) => Object.is(current, value));
  const full = values.length >= (props.valuesMax ?? LIMITS.scanEntriesMax);
  const labelOf = (value: T): string => props.labelOf?.(value) ?? options.find((option) => Object.is(option.value, value))?.label ?? String(value);
  const toggle = (value: T): void => {
    if (chosen(value)) {
      onChange(values.filter((current) => !Object.is(current, value)));
    } else if (!full) {
      onChange([...values, value]);
    }
    setQuery('');
  };
  // Every option the filter shows, chosen at once up to the bound; or, when they all are, none of them.
  const choosable = visible.filter((option) => option.disabled !== true).map((option) => option.value);
  const allChosen = choosable.length > 0 && choosable.every(chosen);
  const toggleAll = (): void => {
    if (allChosen) {
      onChange(values.filter((value) => !choosable.some((each) => Object.is(each, value))));
      return;
    }
    const room = (props.valuesMax ?? LIMITS.scanEntriesMax) - values.length;
    const added = choosable.filter((value) => !chosen(value)).slice(0, Math.max(room, 0));
    onChange([...values, ...added]);
  };
  const addTyped = (): void => {
    const option = visible[highlight];
    if (open && option !== undefined && option.disabled !== true) {
      toggle(option.value);
      return;
    }
    const typed = query.trim() === '' ? undefined : props.valueOfText?.(query);
    if (typed !== undefined && !chosen(typed) && !full) {
      onChange([...values, typed]);
      setQuery('');
    }
  };
  const onKey = (event: KeyboardEvent<HTMLInputElement>): void => {
    switch (event.key) {
      case 'Backspace':
        if (query === '' && values.length > 0) {
          event.preventDefault();
          onChange(values.slice(0, -1));
        }
        return;
      case 'ArrowDown':
        event.preventDefault();
        setOpen(true);
        setHighlight((current) => Math.min(current + 1, Math.max(visible.length - 1, 0)));
        return;
      case 'ArrowUp':
        event.preventDefault();
        setHighlight((current) => Math.max(current - 1, 0));
        return;
      case 'Enter':
        event.preventDefault();
        addTyped();
        return;
      default:
        return;
    }
  };
  return (
    <div
      ref={fieldRef}
      className={`multi-select${open ? ' is-open' : ''}${values.length > 0 ? ' has-values' : ''}${options.length > 0 ? ' has-chevron' : ''}`}
      role="combobox"
      aria-label={props.ariaLabel}
      aria-expanded={open}
      aria-controls={menuId}
      onMouseDown={(event) => {
        // A press on the field (not a chip's remove) puts the caret in its box.
        if (event.target === event.currentTarget) {
          event.preventDefault();
          inputRef.current?.focus();
        }
      }}
    >
      {values.map((value, index) => (
        <span key={index} className="multi-select-chip">
          {labelOf(value)}
          <button
            type="button"
            aria-label={translate('ui.multiSelect.remove', { label: labelOf(value) })}
            tabIndex={-1}
            onClick={() => onChange(values.filter((_, at) => at !== index))}
          >
            <CloseIcon size={9} />
          </button>
        </span>
      ))}
      <input
        ref={inputRef}
        className="multi-select-input"
        aria-label={translate('ui.multiSelect.typeToFilter', { label: props.ariaLabel })}
        value={query}
        placeholder={values.length === 0 ? (props.placeholder ?? translate('ui.choose')) : ''}
        spellCheck={false}
        onChange={(event) => {
          setQuery(event.target.value);
          setHighlight(0);
          setOpen(options.length > 0);
        }}
        onFocus={() => setOpen(options.length > 0)}
        onBlur={() => {
          // Free text left in the box is taken as typed, as Enter would.
          if (props.valueOfText !== undefined && query.trim() !== '') {
            const typed = props.valueOfText(query);
            if (typed !== undefined && !chosen(typed) && !full) {
              onChange([...values, typed]);
            }
            setQuery('');
          }
        }}
        onKeyDown={onKey}
      />
      {options.length > 0 && (
        <button
          type="button"
          className="multi-select-chevron"
          aria-label={translate(open ? 'ui.multiSelect.closeOptions' : 'ui.multiSelect.openOptions')}
          tabIndex={-1}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => {
            setOpen(!open);
            inputRef.current?.focus();
          }}
        >
          <ChevronDownIcon size={11} />
        </button>
      )}
      {open && visible.length > 0 && (
        <MultiSelectMenu
          id={menuId}
          listKey={needle}
          anchor={fieldRef.current ?? undefined}
          options={visible}
          highlight={highlight}
          chosen={chosen}
          onHighlight={setHighlight}
          onToggle={toggle}
          onClose={() => setOpen(false)}
          all={
            props.selectAll === true && choosable.length > 1
              ? { label: translate(allChosen ? 'ui.multiSelect.clearShown' : 'ui.multiSelect.chooseShown', { count: choosable.length }), onToggle: toggleAll }
              : undefined
          }
        />
      )}
    </div>
  );
}

function MultiSelectMenu<T>(props: {
  readonly id: string;
  readonly listKey: string;
  readonly anchor: HTMLElement | undefined;
  readonly options: readonly DropdownOption<T>[];
  readonly highlight: number;
  readonly chosen: (value: T) => boolean;
  readonly onHighlight: (index: number) => void;
  readonly onToggle: (value: T) => void;
  readonly onClose: () => void;
  /** The "Select all" row, when the field offers one. */
  readonly all: { readonly label: string; readonly onToggle: () => void } | undefined;
}) {
  const translate = useTranslate();
  const [position, setPosition] = useState<{ readonly left: number; readonly minWidth: number } & ReturnType<typeof popupBox>>();
  const { anchor, options } = props;
  // A new filter is a new list, so it starts at its first batch.
  const slice = useGrowingSlice(props.listKey, options.length, MENU_BATCH_ROWS);
  const drawn = Math.max(slice.shown, props.highlight + 1);
  const { reveal } = slice;
  useEffect(() => reveal(props.highlight + 1), [reveal, props.highlight]);
  const hasAll = props.all !== undefined;
  useLayoutEffect(() => {
    if (anchor === undefined) {
      return;
    }
    const rectangle = anchor.getBoundingClientRect();
    const rows = options.length + (hasAll ? 1 : 0);
    const wanted = Math.min(rows * OPTION_HEIGHT_PX + MENU_PADDING_PX, MENU_HEIGHT_PX_MAX);
    setPosition({ left: Math.max(POPUP_EDGE_PX, rectangle.left), minWidth: rectangle.width, ...popupBox(rectangle, wanted + POPUP_GAP, window.innerHeight) });
  }, [anchor, options.length, hasAll]);
  if (position === undefined) {
    return undefined;
  }
  return (
    <Popup
      mode="popover"
      anchor={anchor}
      within={anchor}
      onClose={props.onClose}
      id={props.id}
      className="dd-popup multi-select-menu"
      style={{ ...position, width: 'max-content', maxWidth: window.innerWidth - position.left - POPUP_EDGE_PX }}
      role="listbox"
      label={translate('ui.multiSelect.options')}
      ref={slice.rootRef}
    >
      {props.all !== undefined && (
        <div
          role="option"
          aria-selected={false}
          className="dd-option multi-select-all"
          data-multi-select-all
          onMouseDown={(event) => event.preventDefault()}
          onClick={props.all.onToggle}
        >
          <span className="dd-option-label">{props.all.label}</span>
        </div>
      )}
      {options.slice(0, drawn).map((option, index) => (
        <div
          key={String(option.value)}
          role="option"
          aria-selected={props.chosen(option.value)}
          className={`dd-option${index === props.highlight ? ' highlight' : ''}${props.chosen(option.value) ? ' selected' : ''}`}
          onMouseEnter={() => props.onHighlight(index)}
          // The box keeps the caret, so typing goes on filtering after a pick.
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => props.onToggle(option.value)}
        >
          {option.icon !== undefined && <span className="dd-icon">{option.icon}</span>}
          <span className="dd-option-label">{option.label}</span>
          {option.hint !== undefined && <span className="dd-hint">{option.hint}</span>}
          {/* The check ends the row, so icons line up down the left edge. */}
          {props.chosen(option.value) && <CheckIcon size={12} className="dd-check" />}
        </div>
      ))}
      {drawn < options.length && <div ref={slice.sentinelRef} aria-hidden="true" />}
    </Popup>
  );
}
