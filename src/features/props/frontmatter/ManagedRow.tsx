// One row of the Frontmatter manager, shared by all four sections so they look, drag and answer the keyboard alike:
// a grip, a leading visual (a thumbnail, the component cube, a file icon, a value's type), the name in monospace,
// its file quiet beside it, an optional control at its end (a variable's switch), and a menu behind three stacked dots,
// always shown. The menu opens on how often the page uses the row (one muted line), then the row's actions. Rows are
// set apart by fills, never rules.
//
// A row that holds more (a list or an object variable) is a disclosure: a chevron in the grip's column, a muted summary
// at its end ("5 items"), and a press on the row, Enter or Right opens it (Left closes it). A row being replaced through
// a panel's pick (an asset, a component) shows the app's selected fill until the pick ends.
//
// Keyboard: Up and Down move between rows, Enter opens the row's own action, F2 renames, Delete asks to delete,
// Alt+Up and Alt+Down move the row. A rename is typed in place and refused with a toast, never a paragraph.
import { PLATFORM_LIMITS } from '../../../../shared/core/limits';
import { useEffect, useRef, useState, type HTMLAttributes, type KeyboardEvent, type ReactNode, type RefCallback } from 'react';
import { assert } from '../../../../shared/core/assert';
import MoreMenu, { type MenuHeader, type MenuItem } from '../../../ui/MoreMenu';
import TipAnchor from '../../../ui/TipAnchor';
import { ChevronDownIcon, ChevronRightIcon, DragIcon, MoreVerticalIcon } from '../../../ui/Icons';
import { useTranslate } from '../../../lib/i18n/useTranslate';
import type { RowUsage } from './rowUsage';

/** Characters a typed name may run to; a longer one is no name anyone means. */
const NAME_CHARS_MAX = PLATFORM_LIMITS.stringUnitsMax;

/** Wide enough for the usage line and the longest action ("Select the first instance") in most languages. */
const ROW_MENU_WIDTH_PX = 200;

export interface ManagedRowProps {
  readonly leading: ReactNode;
  readonly name: string;
  readonly detail?: string | undefined;
  /** A quiet chip after the name: `side effect`, `Set in code`. */
  readonly badge?: ReactNode;
  readonly usage?: RowUsage | undefined;
  /** A control at the row's end, before its menu: a switch variable's value, on its name's row. */
  readonly trailing?: ReactNode;
  /** What the row as a whole explains on hover. */
  readonly tip?: string | undefined;
  readonly actions: readonly (MenuItem | false | undefined)[];
  /** Drag to reorder, from useListReorder; undefined for a row that cannot move. */
  readonly reorder?: { readonly rowProps: HTMLAttributes<HTMLElement> & { readonly ref: RefCallback<HTMLElement> }; readonly className: string } | undefined;
  readonly onMove?: ((step: -1 | 1) => void) | undefined;
  /** Enter or a click on the row (its name or its leading visual). */
  readonly onOpen?: (() => void) | undefined;
  readonly onDelete?: (() => void) | undefined;
  /** Commits a rename; the row asks for it from its menu or F2. Undefined for a row that cannot be renamed. */
  readonly onRename?: ((next: string) => void) | undefined;
  /** What the rename box starts with when the row's name is not the bare name (`{ getEntry }` renames `getEntry`). */
  readonly renameValue?: string | undefined;
  /** Set to start renaming from outside (the menu); the row clears it through onRenameDone. */
  readonly renaming?: boolean;
  readonly onRenameDone?: (() => void) | undefined;
  /** A key the row's own menu finds the row by, to anchor a picker to it. */
  readonly rowKey?: string | undefined;
  /** A row that opens to show what it holds; its summary ("5 items") is muted at the row's end. */
  readonly disclosure?: { readonly open: boolean; readonly summary: string; readonly onToggle: (next: 'open' | 'closed') => void } | undefined;
  /** The row a panel's pick is replacing: drawn with the app's selected fill until the pick ends. */
  readonly selected?: boolean;
  readonly children?: ReactNode;
}

export default function ManagedRow(props: ManagedRowProps) {
  const translate = useTranslate();
  const [renamingHere, setRenamingHere] = useState(false);
  const renaming = (props.renaming === true || renamingHere) && props.onRename !== undefined;
  const stopRenaming = (): void => {
    setRenamingHere(false);
    props.onRenameDone?.();
  };
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (event.target !== event.currentTarget) {
      return; // A key typed in the rename box or a menu is its own.
    }
    const disclosure = props.disclosure;
    if (disclosure !== undefined && (event.key === 'Enter' || event.key === 'ArrowRight' || event.key === 'ArrowLeft')) {
      event.preventDefault();
      disclosure.onToggle(event.key === 'ArrowRight' || (event.key === 'Enter' && !disclosure.open) ? 'open' : 'closed');
      return;
    }
    rowKey(event, { ...props, startRename: () => setRenamingHere(true) });
  };
  const disclosure = props.disclosure;
  const selected = props.selected === true;
  const row = (
    <div
      {...props.reorder?.rowProps}
      className={`fm-row ${props.reorder?.className ?? ''} ${renaming ? 'is-renaming' : ''} ${selected ? 'is-selected' : ''}`}
      role="treeitem"
      aria-selected={selected}
      aria-expanded={disclosure?.open}
      aria-label={props.name}
      data-row-key={props.rowKey}
      tabIndex={0}
      onKeyDown={onKeyDown}
      onClick={(event) => {
        const target = event.target;
        if (target !== event.currentTarget && !(target instanceof Element && target.closest('.fm-row-main, .fm-row-leading, .fm-row-grip') !== null)) {
          return;
        }
        if (disclosure !== undefined) {
          disclosure.onToggle(disclosure.open ? 'closed' : 'open');
        } else if (target === event.currentTarget || !(target instanceof Element && target.closest('.fm-row-grip') !== null)) {
          props.onOpen?.();
        }
      }}
    >
      {/* The grip's slot stays for a row that cannot move, so every row's icon and name sit in the same columns. */}
      {disclosure === undefined ? (
        <span className="fm-row-grip" aria-hidden="true" data-drag-through="">
          {props.reorder !== undefined && <DragIcon size={12} />}
        </span>
      ) : (
        <span className="fm-row-grip is-chevron" aria-hidden="true" data-drag-through="">
          {disclosure.open ? <ChevronDownIcon size={10} /> : <ChevronRightIcon size={10} />}
        </span>
      )}
      <span className="fm-row-leading" aria-hidden="true">
        {props.leading}
      </span>
      {renaming ? (
        <RenameBox
          name={props.renameValue ?? props.name}
          label={translate('frontmatter.renameLabel', { name: props.renameValue ?? props.name })}
          onDone={stopRenaming}
          onCommit={props.onRename}
        />
      ) : (
        <span className="fm-row-main">
          <span className="fm-row-name">{props.name}</span>
          {props.badge}
          {props.detail !== undefined && <span className="fm-row-detail">{props.detail}</span>}
        </span>
      )}
      {!renaming && disclosure !== undefined && <span className="fm-row-summary">{disclosure.summary}</span>}
      {!renaming && props.trailing}
      {!renaming && (
        <MoreMenu
          items={props.actions}
          title={translate('frontmatter.actions', { name: props.name })}
          width={ROW_MENU_WIDTH_PX}
          className="fm-row-menu"
          icon={<MoreVerticalIcon size={13} />}
          header={usageHeader(props.usage)}
        />
      )}
      {props.children}
    </div>
  );
  const tip = props.tip;
  return tip === undefined ? (
    row
  ) : (
    <TipAnchor text={tip} className="fm-row-tip">
      {row}
    </TipAnchor>
  );
}

// The keyboard of one focused row: everything a pointer can do from it.
function rowKey(event: KeyboardEvent<HTMLDivElement>, row: ManagedRowProps & { readonly startRename: () => void }): void {
  const sibling = (step: -1 | 1): Element | undefined => {
    const rows = [...(event.currentTarget.closest('.fm-manager')?.querySelectorAll('.fm-row') ?? [])];
    const index = rows.indexOf(event.currentTarget);
    return rows[index + step];
  };
  if (event.altKey && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) {
    event.preventDefault();
    row.onMove?.(event.key === 'ArrowUp' ? -1 : 1);
    return;
  }
  switch (event.key) {
    case 'ArrowUp':
    case 'ArrowDown': {
      event.preventDefault();
      const next = sibling(event.key === 'ArrowUp' ? -1 : 1);
      if (next instanceof HTMLElement) {
        next.focus();
      }
      return;
    }
    case 'Enter':
      event.preventDefault();
      row.onOpen?.();
      return;
    case 'F2':
      if (row.onRename !== undefined) {
        event.preventDefault();
        row.startRename();
      }
      return;
    case 'Delete':
    case 'Backspace':
      if (row.onDelete !== undefined) {
        event.preventDefault();
        row.onDelete();
      }
      return;
    default:
      return;
  }
}

function RenameBox(props: {
  readonly name: string;
  readonly label: string;
  readonly onCommit: ((next: string) => void) | undefined;
  readonly onDone: () => void;
}) {
  const [draft, setDraft] = useState(props.name);
  const input = useRef<HTMLInputElement>(null);
  const settled = useRef(false);
  useEffect(() => {
    input.current?.focus();
    input.current?.select();
  }, []);
  const finish = (how: { readonly commit: boolean }): void => {
    if (settled.current) {
      return;
    }
    settled.current = true;
    const next = draft.trim();
    assert(next.length <= NAME_CHARS_MAX, 'A typed name stays inside its bound');
    if (how.commit && next !== '' && next !== props.name) {
      props.onCommit?.(next);
    }
    props.onDone();
  };
  return (
    <input
      ref={input}
      className="fm-row-rename"
      aria-label={props.label}
      value={draft}
      maxLength={NAME_CHARS_MAX}
      spellCheck={false}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={() => finish({ commit: true })}
      onKeyDown={(event) => {
        if (event.key === 'Enter') {
          event.preventDefault();
          finish({ commit: true });
        } else if (event.key === 'Escape') {
          event.preventDefault();
          event.stopPropagation();
          finish({ commit: false });
        }
      }}
    />
  );
}

// The head of the row's menu: how often the page uses the row, one muted line above the actions. The count is never
// drawn on the row itself: a lone "1" on every row told nobody anything, so it is said here, in words.
function usageHeader(usage: RowUsage | undefined): MenuHeader | undefined {
  if (usage === undefined) {
    return undefined;
  }
  assert(usage.label.length > 0, 'A usage line says something');
  return { content: <span className="fm-usage-count">{usage.label}</span>, rowCount: 1 };
}
