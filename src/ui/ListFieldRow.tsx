import type { HTMLAttributes, MouseEventHandler, ReactNode, Ref } from 'react';
import { DragIcon, TrashIcon } from './Icons';
import { useTranslate } from '../lib/i18n/useTranslate';
import { assert } from '../../shared/core/assert';
import { DropLine } from './DropLine';

interface ListFieldRowProps {
  readonly children: ReactNode;
  readonly icon?: ReactNode;
  readonly grip?: ReactNode;
  readonly className?: string;
  readonly triggerClassName?: string;
  readonly rowProps?: HTMLAttributes<HTMLDivElement> & { readonly ref?: Ref<HTMLDivElement> };
  readonly expanded?: boolean;
  readonly disabled: boolean;
  readonly removeDisabled: boolean;
  readonly removeLabel: string;
  readonly onOpen: MouseEventHandler<HTMLButtonElement>;
  readonly onRemove: () => void;
  /** What closes the row after its remove button: a property's warning. */
  readonly trailing?: ReactNode;
  /** Where a dragged row would land beside this one (listDropLine): the Navigator's insertion line, above or below. */
  readonly drop?: ListDropLine | undefined;
}

export type ListDropLine = 'before' | 'after';

// Which edge of row `index` carries the insertion line for a drag whose landing gap is `gap` (0 before the first
// row, `count` after the last). Every gap is drawn once: on the row it precedes, or under the last row for the end,
// so the line sits between rows exactly where the row would land, never on two rows at once.
export function listDropLine(index: number, gap: number | undefined, count: number): ListDropLine | undefined {
  assert(Number.isSafeInteger(index), 'listDropLine: the row index is an integer');
  assert(index >= 0, 'listDropLine: the row is one of the list');
  assert(index < count, 'listDropLine: the row is one of the list');
  if (gap === undefined) {
    return undefined;
  }
  assert(gap >= 0, 'listDropLine: the gap is inside the list');
  assert(gap <= count, 'listDropLine: the gap is inside the list');
  if (gap === index) {
    return 'before';
  }
  if (gap === count) {
    return index === count - 1 ? 'after' : undefined;
  }
  return undefined;
}

// Property definitions and option values share one row so their sizing cannot drift apart.
// A drop is drawn with the Navigator's own line (DropLine.tsx) in a zero-height gap on the row's edge, so the row's
// own fill, border and size never change while a drag is over it.
export default function ListFieldRow(props: ListFieldRowProps) {
  const translate = useTranslate();
  return (
    <div {...props.rowProps} className={`list-field-row ${props.className ?? ''}`}>
      {props.drop !== undefined && (
        <span className={`list-field-gap is-${props.drop}`} aria-hidden="true">
          <DropLine />
        </span>
      )}
      {props.grip ?? (
        <span className="list-field-grip" aria-hidden="true">
          <DragIcon size={12} />
        </span>
      )}
      <button
        type="button"
        className={`list-field-text ${props.triggerClassName ?? ''}`}
        aria-expanded={props.expanded}
        disabled={props.disabled}
        onClick={props.onOpen}
      >
        {props.icon && (
          <span className="list-field-icon" aria-hidden="true">
            {props.icon}
          </span>
        )}
        {props.children}
      </button>
      <button
        type="button"
        className="ghost list-field-remove"
        title={translate('ui.remove')}
        aria-label={props.removeLabel}
        disabled={props.removeDisabled}
        onClick={props.onRemove}
      >
        <TrashIcon size={12} />
      </button>
      {props.trailing}
    </div>
  );
}
