// A choice field edited in place: a list of its choices dropped from the cell, as Airtable's single select drops
// one. Typing narrows it (a character typed on the chosen cell starts the search), Up and Down move, Enter or a
// click picks, Escape leaves the value as it was. "Clear" empties the field, as Delete does on the cell.
import { useEffect, useMemo, useRef, useState } from 'react';
import { assert } from '../../../../../shared/core/assert';
import { useTranslate } from '../../../../lib/i18n/useTranslate';
import { CheckIcon, SearchIcon } from '../../../../ui/Icons';
import { foldForSearch } from '../../../../ui/Dropdown';
import { useGrowingSlice } from '../../../../ui/growingSlice';
import { AnchoredPanel } from '../AnchoredPanel';
import type { ChoiceOption } from '../tableTypes';
import type { CellFinish } from '../useTableGrid';

/** Choices drawn at a time; scrolling to the end draws the next ones. */
const CHOICES_BATCH = 200;

export function ChoiceEditor(props: {
  readonly anchor: HTMLElement | undefined;
  readonly options: readonly ChoiceOption[];
  readonly current: string;
  readonly query: string;
  readonly label: string;
  readonly onFinish: (finish: CellFinish) => void;
}) {
  const translate = useTranslate();
  const [query, setQuery] = useState(props.query);
  const input = useRef<HTMLInputElement>(null);
  const done = useRef(false);
  const shown = useMemo(() => {
    const words = foldForSearch(query.trim());
    return words === '' ? props.options : props.options.filter((option) => foldForSearch(option.label).includes(words));
  }, [props.options, query]);
  const rows = [...shown.map((option) => ({ value: option.value, label: option.label })), { value: '', label: translate('cmsGrid.edit.clear') }];
  const [highlight, setHighlight] = useState(() =>
    Math.max(
      0,
      rows.findIndex((row) => row.value === props.current && row.value !== ''),
    ),
  );
  const at = Math.min(highlight, rows.length - 1);
  const slice = useGrowingSlice(query, rows.length, CHOICES_BATCH);
  const { reveal } = slice;
  // The keyboard and the current value reach any row: one past what is drawn is drawn first.
  useEffect(() => reveal(at + 1), [at, reveal]);
  assert(rows.length >= 1, 'ChoiceEditor: the clear row is always listed');
  const finish = (result: CellFinish) => {
    if (done.current) {
      return;
    }
    done.current = true;
    props.onFinish(result);
  };
  useEffect(() => {
    input.current?.focus({ preventScroll: true });
  }, []);
  const listId = `cms-grid-choice-${props.label.length}`;
  return (
    <AnchoredPanel
      anchor={props.anchor}
      placement="over"
      label={props.label}
      className="cms-grid-choice"
      widthPxMin={220}
      onClose={() => finish({ kind: 'cancel' })}
      onEscape={() => finish({ kind: 'cancel' })}
    >
      <label className="cms-grid-choice-search">
        <SearchIcon size={12} />
        <input
          ref={input}
          value={query}
          role="combobox"
          aria-expanded={true}
          aria-controls={listId}
          aria-activedescendant={`${listId}-${at}`}
          aria-label={props.label}
          placeholder={translate('cmsGrid.edit.findChoice')}
          onChange={(event) => {
            setQuery(event.target.value);
            setHighlight(0);
          }}
          onKeyDown={(event) => {
            event.stopPropagation();
            if (event.key === 'ArrowDown') {
              event.preventDefault();
              setHighlight(Math.min(at + 1, rows.length - 1));
            } else if (event.key === 'ArrowUp') {
              event.preventDefault();
              setHighlight(Math.max(at - 1, 0));
            } else if (event.key === 'Enter' || event.key === 'Tab') {
              event.preventDefault();
              const row = rows[at];
              if (row !== undefined) {
                finish({ kind: 'save', text: row.value, then: event.key === 'Tab' ? (event.shiftKey ? 'previous' : 'next') : 'stay' });
              }
            } else if (event.key === 'Escape') {
              event.preventDefault();
              finish({ kind: 'cancel' });
            }
          }}
        />
      </label>
      <div ref={slice.rootRef} className="cms-grid-choice-list" role="listbox" id={listId} aria-label={props.label}>
        {rows.slice(0, slice.shown).map((row, index) => (
          <button
            type="button"
            key={`${row.value}\u0000${index}`}
            id={`${listId}-${index}`}
            role="option"
            aria-selected={index === at}
            tabIndex={-1}
            className={`cms-grid-choice-row${index === at ? ' is-highlighted' : ''}${row.value === '' ? ' is-clear' : ''}`}
            onPointerEnter={() => setHighlight(index)}
            onClick={() => finish({ kind: 'save', text: row.value, then: 'stay' })}
          >
            <span className="cms-grid-choice-label">{row.label}</span>
            {row.value !== '' && row.value === props.current && <CheckIcon size={12} />}
          </button>
        ))}
        {slice.more && <div ref={slice.sentinelRef} aria-hidden="true" />}
      </div>
    </AnchoredPanel>
  );
}
