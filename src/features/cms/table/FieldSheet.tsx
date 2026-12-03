// Where a field's own editor opens over the table: a dialog beside the table on
// a wide screen, a full-width sheet from the bottom on a phone. While the
// on-screen keyboard is up, the sheet rises above it (the visual viewport says
// how much of the window the keyboard covers) and the focused control scrolls
// into what is left, so the field being typed into is never hidden.
import { useEffect, useRef, type ReactNode, type RefObject } from 'react';
import Popup from '../../../ui/Popup';
import { CloseIcon } from '../../../ui/Icons';
import { useTranslate } from '../../../lib/i18n/useTranslate';

export function FieldSheet(props: {
  readonly title: string;
  /** The item the field belongs to, under the field's name; absent for a bulk set. */
  readonly subtitle?: string | undefined;
  readonly onClose: () => void;
  /** Buttons at the foot; absent, the sheet has one Done. */
  readonly footer?: ((close: () => void) => ReactNode) | undefined;
  readonly children: ReactNode;
}) {
  const translate = useTranslate();
  const surface = useRef<HTMLDivElement>(null);
  useKeyboardInset(surface);
  return (
    <Popup ref={surface} className="modal cms-table-sheet" onClose={props.onClose} dismissible={true} label={props.title}>
      {({ close }) => (
        <>
          <div className="modal-header cms-table-sheet-header">
            <span className="cms-table-sheet-titles">
              <span className="cms-table-sheet-title">{props.title}</span>
              {props.subtitle !== undefined && <span className="cms-table-sheet-subtitle">{props.subtitle}</span>}
            </span>
            <button
              type="button"
              className="ghost cms-table-sheet-close"
              data-tooltip={translate('ui.close')}
              aria-label={translate('ui.close')}
              onClick={close}
            >
              <CloseIcon size={12} />
            </button>
          </div>
          <div className="modal-body cms-table-sheet-body">{props.children}</div>
          <div className="modal-footer cms-table-sheet-footer">
            {props.footer === undefined ? (
              <button type="button" className="primary" onClick={close}>
                {translate('cms.settings.done')}
              </button>
            ) : (
              props.footer(close)
            )}
          </div>
        </>
      )}
    </Popup>
  );
}

// The keyboard's height as a CSS variable on the sheet, and the focused
// control kept in view above it. Desktop has no on-screen keyboard: the
// variable stays 0 and nothing moves.
function useKeyboardInset(surface: RefObject<HTMLDivElement>): void {
  useEffect(() => {
    const viewport = typeof window === 'undefined' ? undefined : window.visualViewport;
    if (viewport === undefined || viewport === null) {
      return undefined;
    }
    const update = () => {
      const covered = Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop);
      surface.current?.style.setProperty('--cms-table-keyboard', `${Math.round(covered)}px`);
    };
    const reveal = (event: FocusEvent) => {
      const target = event.target;
      if (target instanceof HTMLElement && surface.current?.contains(target) === true) {
        // After the keyboard has finished rising, which resizes the viewport first.
        requestAnimationFrame(() => target.scrollIntoView({ block: 'nearest' }));
      }
    };
    update();
    viewport.addEventListener('resize', update);
    viewport.addEventListener('scroll', update);
    document.addEventListener('focusin', reveal);
    return () => {
      viewport.removeEventListener('resize', update);
      viewport.removeEventListener('scroll', update);
      document.removeEventListener('focusin', reveal);
    };
  }, [surface]);
}
