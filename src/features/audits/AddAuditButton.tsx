// The Audits panel's own "Add audit" button, at the end of the list, so adding an audit does not hide in the header's ⋯.
// A secondary fill button (adding is not the panel's main action, so it is not the blue primary); it opens the same starts as
// the custom audit dialog's Add menu (blank, then each preset) and opens the editor on the one picked. When the project's own
// tools have recommended audits it can add, the first row opens them (lint/RecommendedPicker.tsx).
import { useRef, useState, type CSSProperties } from 'react';
import { assert } from '../../../shared/core/assert';
import type { CustomAuditPreset } from '../../../shared/properties/customAudits';
import { useTranslate } from '../../lib/i18n/useTranslate';
import { PlusIcon } from '../../ui/Icons';
import { MenuSurface, menuBoxBelow } from '../../ui/MoreMenu';
import { presetChoices } from './CustomAuditDialog';

/** The menu's width: the longest preset name fits on one line. */
const ADD_MENU_WIDTH_PX = 260;
/** The menu keeps this far from the window's edges, as MoreMenu's do. */
const MENU_EDGE_PX = 8;

export function AddAuditButton(props: {
  readonly onPick: (preset: CustomAuditPreset | undefined) => void;
  /** A first row that opens the recommended audits of the project's own tools, when it can add any. */
  readonly recommended?: { readonly label: string; readonly onSelect: () => void };
}) {
  const translate = useTranslate();
  const [open, setOpen] = useState(false);
  // Kept after the menu closes, as MoreMenu keeps it, so the menu's closing animation has a place to play.
  const [box, setBox] = useState<CSSProperties | undefined>(undefined);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const choices = presetChoices(translate);
  assert(choices.length > 0, 'AddAuditButton: something to start from');
  const rows = [
    ...(props.recommended === undefined ? [] : [props.recommended]),
    ...choices.map((choice) => ({ label: choice.label, onSelect: () => props.onPick(choice.preset) })),
  ];
  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        className={`audits-add ${open ? 'is-open' : ''}`}
        data-tooltip={translate('auditsUi.add.title')}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => {
          if (open) {
            setOpen(false);
            return;
          }
          const rect = buttonRef.current?.getBoundingClientRect();
          assert(rect !== undefined, 'AddAuditButton: the button is drawn when clicked');
          // Under the button, its left edges aligned (the button starts the row), kept inside the window.
          const left = Math.max(MENU_EDGE_PX, Math.min(rect.left, window.innerWidth - ADD_MENU_WIDTH_PX - MENU_EDGE_PX));
          setBox({ ...menuBoxBelow(rect, rows.length, ADD_MENU_WIDTH_PX), left });
          setOpen(true);
        }}
      >
        <PlusIcon size={12} />
        {translate('auditsUi.add.button')}
      </button>
      {box !== undefined && (
        <MenuSurface
          open={open}
          anchor={buttonRef.current ?? undefined}
          rows={rows}
          box={box}
          width={ADD_MENU_WIDTH_PX}
          menuRef={menuRef}
          close={() => setOpen(false)}
        />
      )}
    </>
  );
}
