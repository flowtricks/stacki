// The vertical three dots at the end of a row: always shown, opening the row's menu (MoreMenu, so the menu is the
// app's one menu surface). The glyph is Central's own `more` drawing (Icons.tsx MoreIcon) turned a quarter, so no
// icon is drawn outside the central icon system. Shared, so every row that wears it looks and behaves alike.
import { assert } from '../../shared/core/assert';
import MoreMenu, { type MenuItem } from './MoreMenu';
import { MoreIcon } from './Icons';
import './rowKebab.css';

export interface RowKebabProps {
  readonly items: readonly (MenuItem | false | undefined)[];
  /** The button's name: `Actions for services`. */
  readonly title: string;
  /** The menu's width, in pixels. */
  readonly width?: number;
  readonly className?: string;
}

export default function RowKebab({ items, title, width = 210, className = '' }: RowKebabProps) {
  assert(title.trim() !== '', 'RowKebab: the button has a name');
  assert(width > 0, 'RowKebab: the menu has a width');
  return (
    // The row's own tooltip stays away from the dots and the menu they open (TipAnchor.tsx data-tip-ignore).
    <span className="row-kebab-slot" data-tip-ignore="">
      <MoreMenu
        items={items}
        title={title}
        width={width}
        className={`row-kebab ${className}`}
        icon={
          <span className="row-kebab-glyph" aria-hidden="true">
            <MoreIcon size={13} />
          </span>
        }
      />
    </span>
  );
}
