// The drag grip at the start of a reorderable row, and the row's keyboard way to move: never an up or a down
// button (the owner's rule, docs/ui-conventions.md). A pointer drags the row from it (useListReorder's rowProps on
// the row; `data-drag-through` lets the press reach the row). From the keyboard, focus the grip and press Space or
// Enter to lift the row, the arrow keys to move it a place at a time, and Space, Enter, Escape or Tab to put it
// down; each step is announced to screen readers through the grip's own live region.
import { useLayoutEffect, useRef, useState } from 'react';
import { assert } from '../../shared/core/assert';
import { LIMITS } from '../../shared/core/limits';
import { useTranslate } from '../lib/i18n/useTranslate';
import { DragIcon } from './Icons';
import './reorderGrip.css';

export interface ReorderGripProps {
  /** The row's name, for the grip's label and what is announced. */
  readonly label: string;
  readonly index: number;
  readonly count: number;
  readonly disabled: boolean;
  readonly className?: string;
  /** Moves the row at `source` into gap `gap` (0 before the first row, `count` after the last), as useListReorder does. */
  readonly onMove: (source: number, gap: number) => void;
}

/** The keyboard's step for a key while a row is lifted: the gap it moves into, `drop`, or `ignore`. */
export type ReorderKeyStep = { readonly kind: 'move'; readonly gap: number } | { readonly kind: 'drop' } | { readonly kind: 'ignore' };

/** What `key` does to a lifted row at `index` of `count`. Pure, so the gesture is testable without a DOM. */
export function reorderKeyStep(key: string, index: number, count: number): ReorderKeyStep {
  assert(Number.isSafeInteger(index), 'reorderKeyStep: the index is an integer');
  assert(index >= 0, 'reorderKeyStep: the row is one of the list');
  assert(index < count, 'reorderKeyStep: the row is one of the list');
  assert(count <= LIMITS.scanEntriesMax, 'reorderKeyStep: the list is bounded');
  switch (key) {
    case 'ArrowUp':
      return index > 0 ? { kind: 'move', gap: index - 1 } : { kind: 'ignore' };
    case 'ArrowDown':
      return index < count - 1 ? { kind: 'move', gap: index + 2 } : { kind: 'ignore' };
    case 'Home':
      return index > 0 ? { kind: 'move', gap: 0 } : { kind: 'ignore' };
    case 'End':
      return index < count - 1 ? { kind: 'move', gap: count } : { kind: 'ignore' };
    case ' ':
    case 'Enter':
    case 'Escape':
      return { kind: 'drop' };
    default:
      return { kind: 'ignore' };
  }
}

export default function ReorderGrip({ label, index, count, disabled, className = '', onMove }: ReorderGripProps) {
  const translate = useTranslate();
  const [lifted, setLifted] = useState(false);
  const [said, setSaid] = useState('');
  assert(index < count, 'ReorderGrip: the row is one of the list');
  // A keyboard move reorders the rows, and moving the row's node can take the focus off the grip: the grip keeps
  // the row lifted through that, and takes the focus back once the row is drawn at its new place.
  const button = useRef<HTMLButtonElement>(null);
  const moving = useRef(false);
  useLayoutEffect(() => {
    if (moving.current) {
      moving.current = false;
      button.current?.focus();
    }
  }, [index]);
  const position = { name: label, position: index + 1, count };
  return (
    <button
      type="button"
      className={`reorder-grip ${className}${lifted ? ' is-lifted' : ''}`}
      data-drag-through=""
      aria-label={translate('ui.reorder.grip', { name: label })}
      aria-pressed={lifted}
      data-tooltip={translate('ui.reorder.hint')}
      disabled={disabled || count < 2}
      ref={button}
      onBlur={() => {
        if (!moving.current) {
          setLifted(false);
        }
      }}
      onKeyDown={(event) => {
        if (!lifted) {
          if (event.key === ' ' || event.key === 'Enter') {
            event.preventDefault();
            setLifted(true);
            setSaid(translate('ui.reorder.lifted', position));
          }
          return;
        }
        const step = reorderKeyStep(event.key, index, count);
        switch (step.kind) {
          case 'move': {
            event.preventDefault();
            const target = step.gap > index ? step.gap - 1 : step.gap;
            moving.current = true;
            onMove(index, step.gap);
            setSaid(translate('ui.reorder.moved', { name: label, position: target + 1, count }));
            return;
          }
          case 'drop':
            event.preventDefault();
            setLifted(false);
            setSaid(translate('ui.reorder.dropped', position));
            return;
          case 'ignore':
            return;
          default: {
            const exhaustive: never = step;
            return exhaustive;
          }
        }
      }}
    >
      <DragIcon size={12} />
      <span className="reorder-grip-said" aria-live="assertive">
        {said}
      </span>
    </button>
  );
}
