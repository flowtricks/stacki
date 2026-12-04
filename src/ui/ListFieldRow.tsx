import type { HTMLAttributes, MouseEventHandler, ReactNode, Ref } from 'react';
import { DragIcon, TrashIcon } from './Icons';
import { useTranslate } from '../lib/i18n/useTranslate';
import { DropGap, type DropEdge } from './DropLine';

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
  /** Where a dragged row would land beside this one (dropEdgeOf): the Navigator's insertion line, above or below. */
  readonly drop?: DropEdge | undefined;
}

// Property definitions and option values share one row so their sizing cannot drift apart.
// A drop is drawn with the Navigator's own line (DropLine.tsx DropGap) in a zero-height gap on the row's edge, so the row's
// own fill, border and size never change while a drag is over it.
export default function ListFieldRow(props: ListFieldRowProps) {
  const translate = useTranslate();
  return (
    <div {...props.rowProps} className={`list-field-row ${props.className ?? ''}`}>
      {props.drop !== undefined && <DropGap edge={props.drop} />}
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
        data-tooltip={translate('ui.remove')}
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
