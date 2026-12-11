// The menu an MDX body's Component tool opens: a search at the top and the project's components below it, grouped by
// folder the way the Components panel groups them, each with the component icon. It is drawn with the Dropdown's own
// menu look (`dd-popup`, `dd-option`), so it reads as every other searchable menu in the app; Up, Down and Enter move
// and choose, Escape closes.
import { Fragment, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import type { ScanComponent } from '../../shared/properties/projectScan';
import { useTranslate } from '../lib/i18n/useTranslate';
import { useMenuEnd } from './Dropdown';
import { foldForSearch } from './dropdownSearch';
import { useGrowingSlice } from './growingSlice';
import { ComponentIcon } from './Icons';
import { componentPickerRows } from './mdxComponents';
import Popup from './Popup';

const PICKER_WIDTH_PX = 280;
const PICKER_HEIGHT_PX_MAX = 360;
const PICKER_EDGE_PX = 8;
const PICKER_BATCH_ROWS = 200;

export function MdxComponentPicker(props: {
  readonly anchor: HTMLElement | undefined;
  readonly components: readonly ScanComponent[];
  readonly onChoose: (component: ScanComponent) => void;
  readonly onClose: () => void;
}) {
  const translate = useTranslate();
  const [query, setQuery] = useState('');
  const [highlight, setHighlight] = useState(0);
  const search = useRef<HTMLInputElement | undefined>(undefined);
  const rows = useMemo(() => componentPickerRows(props.components, foldForSearch(query.trim())), [props.components, query]);
  const open = props.anchor !== undefined;
  // A site can have hundreds of components: they are drawn a batch at a time, and search runs over all of them.
  const slice = useGrowingSlice(query, rows.length, PICKER_BATCH_ROWS);
  const drawn = Math.max(slice.shown, Math.min(highlight + 1, rows.length));
  const { reveal } = slice;
  useEffect(() => reveal(highlight + 1), [reveal, highlight]);
  const endRef = useMenuEnd(slice, { searchable: true });
  useEffect(() => {
    if (open) {
      setQuery('');
      setHighlight(0);
      search.current?.focus();
    }
  }, [open]);
  const choose = (component: ScanComponent | undefined): void => {
    if (component !== undefined) {
      props.onClose();
      props.onChoose(component);
    }
  };
  return (
    <Popup
      mode="popover"
      open={open}
      anchor={props.anchor}
      onClose={props.onClose}
      className="dd-popup dd-searchable rich-component-picker"
      role="dialog"
      label={translate('ui.richMdx.insert')}
      style={pickerStyle(props.anchor)}
    >
      <input
        // The search takes the keys as soon as the menu is there: the popup mounts its content after it opens, so an
        // effect on `open` runs before this field exists.
        ref={(element) => {
          search.current = element ?? undefined;
          if (element !== null && element.ownerDocument.activeElement !== element) {
            requestAnimationFrame(() => element.focus());
          }
        }}
        className="dd-search"
        value={query}
        placeholder={translate('ui.richMdx.search')}
        aria-label={translate('ui.richMdx.search')}
        spellCheck={false}
        onChange={(event) => {
          setQuery(event.target.value);
          setHighlight(0);
        }}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown') {
            event.preventDefault();
            setHighlight((at) => Math.min(at + 1, rows.length - 1));
          } else if (event.key === 'ArrowUp') {
            event.preventDefault();
            setHighlight((at) => Math.max(at - 1, 0));
          } else if (event.key === 'Enter') {
            event.preventDefault();
            choose(rows[highlight]?.component);
          }
        }}
      />
      <div className="dd-list" role="listbox" aria-label={translate('ui.richMdx.insert')}>
        {rows.slice(0, drawn).map((row, index) => (
          <Fragment key={row.component.path}>
            {row.folder !== rows[index - 1]?.folder && row.folder !== '' && <div className="dd-group-label">{row.folder}</div>}
            <div
              className={`dd-option${index === highlight ? ' highlight' : ''}`}
              role="option"
              aria-selected={index === highlight}
              onMouseEnter={() => setHighlight(index)}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => choose(row.component)}
            >
              <span className="dd-icon">
                <ComponentIcon size={14} />
              </span>
              <span className="dd-option-label">{row.component.name}</span>
            </div>
          </Fragment>
        ))}
        {drawn < rows.length && <div ref={endRef} aria-hidden="true" />}
        {rows.length === 0 && <div className="dd-empty">{translate('ui.dropdown.noMatch')}</div>}
      </div>
    </Popup>
  );
}

// Under the button it opens from, its far edge lined up with the button's, kept inside the window.
function pickerStyle(anchor: HTMLElement | undefined): CSSProperties {
  if (anchor === undefined) {
    return {};
  }
  const box = anchor.getBoundingClientRect();
  const left = Math.max(PICKER_EDGE_PX, Math.min(box.right - PICKER_WIDTH_PX, window.innerWidth - PICKER_WIDTH_PX - PICKER_EDGE_PX));
  const top = box.bottom + 4;
  return { position: 'fixed', top, left, width: PICKER_WIDTH_PX, maxHeight: Math.min(PICKER_HEIGHT_PX_MAX, window.innerHeight - top - PICKER_EDGE_PX) };
}
