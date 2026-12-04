// A shared reset menu keeps field labels consistent across props and content editors.
import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { CornerIcon, ResetIcon } from './Icons';
import { popupLayer } from './popupLayer';
import { useTranslate } from '../lib/i18n/useTranslate';

export interface ResetMenuProps {
  readonly position: { readonly left: number; readonly top: number };
  readonly onReset: () => void;
  readonly resetLabel?: string;
  readonly onUnbind?: (() => void) | undefined;
  readonly unbindLabel: string;
  /** The second item's icon; the unbind corner when absent. */
  readonly unbindIcon?: React.ReactNode;
  /** Why the reset item cannot run, shown the same way. */
  readonly resetDisabledReason?: string | undefined;
  readonly onClose: () => void;
}
export function ResetLabel(props: {
  readonly label: React.ReactNode;
  readonly active: boolean;
  readonly onReset: () => void;
  /** Why this value cannot be reset from its label (a default the component's own code computes): the menu shows Reset, disabled, with this reason. */
  readonly resetDisabledReason?: string | undefined;
  /**
   * `overridden`: what the field shows is not what every element it edits shows (some set their own): the label is the
   * Style panel's orange, `tip` says why, and Reset makes them all take this value.
   */
  readonly tone?: 'overridden' | undefined;
  readonly tip?: string | undefined;
  /** The reset item's words ("Reset to default (Either way)"); "Reset" when absent. */
  readonly resetText?: string | undefined;
  /** A second item before Reset (Config's "Open as code" for a value only code can change). */
  readonly also?: { readonly label: string; readonly icon: React.ReactNode; readonly run: () => void } | undefined;
}) {
  const translate = useTranslate();
  const [position, setPosition] = useState<ResetMenuProps['position']>();
  const layer = useRef<HTMLElement>(popupLayer());
  const reset = () => {
    setPosition(undefined);
    props.onReset();
  };
  return (
    <>
      <span
        className={`prop-label${props.tone === 'overridden' ? ' embed-editor_prop-orange' : props.active ? ' set' : ''}`}
        role={props.active ? 'button' : undefined}
        tabIndex={props.active ? 0 : undefined}
        data-tooltip={props.tip ?? (props.active ? translate('ui.resetLabel.title') : undefined)}
        onClick={(event) => {
          event.preventDefault();
          if (!props.active) {
            return;
          }
          if (event.altKey) {
            reset();
          } else {
            const bounds = event.currentTarget.getBoundingClientRect();
            layer.current = resetMenuLayer(event.currentTarget);
            setPosition({ left: bounds.left, top: bounds.bottom + 4 });
          }
        }}
        onKeyDown={(event) => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            event.currentTarget.click();
          }
        }}
      >
        {props.label}
      </span>
      {props.active &&
        position &&
        createPortal(
          <ResetMenu
            position={position}
            onReset={reset}
            resetLabel={props.resetText ?? translate('ui.reset')}
            onUnbind={
              props.also === undefined
                ? undefined
                : () => {
                    setPosition(undefined);
                    props.also?.run();
                  }
            }
            unbindLabel={props.also?.label ?? ''}
            unbindIcon={props.also?.icon}
            resetDisabledReason={props.resetDisabledReason}
            onClose={() => setPosition(undefined)}
          />,
          layer.current,
        )}
    </>
  );
}

// The menu is fixed to the viewport, so it renders outside the label's own
// boxes: a scroll area's fade mask (Settings) would otherwise fade it. Inside
// a popup it renders into that popup's surface, so it stays in the popup's top
// layer and a press on it is a press inside the popup, not a dismissal.
function resetMenuLayer(label: HTMLElement): HTMLElement {
  return label.closest<HTMLElement>('.popup-surface') ?? popupLayer();
}

export function ResetMenu({ position, onReset, resetLabel, onUnbind, unbindLabel, unbindIcon, resetDisabledReason, onClose }: ResetMenuProps) {
  const translate = useTranslate();
  const resetText = resetLabel ?? translate('ui.resetLabel.toDefault');
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onDown = (event: MouseEvent) => {
      if (ref.current && !(event.target instanceof window.Node && ref.current.contains(event.target))) {
        onClose();
      }
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    const onScroll = (event: Event) => {
      if (ref.current && event.target instanceof window.Node && ref.current.contains(event.target)) {
        return;
      }
      onClose();
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', onClose);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', onClose);
    };
  }, [onClose]);

  return (
    <div ref={ref} className="prop-menu" style={{ left: position.left, top: position.top }}>
      {onUnbind && (
        <div className="prop-menu-item" onClick={onUnbind}>
          {unbindIcon ?? <CornerIcon size={12} />}
          {unbindLabel}
        </div>
      )}
      <div
        className={`prop-menu-item${resetDisabledReason === undefined ? '' : ' disabled'}`}
        aria-disabled={resetDisabledReason !== undefined}
        data-tooltip={resetDisabledReason}
        onClick={resetDisabledReason === undefined ? onReset : undefined}
      >
        <ResetIcon size={12} />
        {resetText}
      </div>
    </div>
  );
}
