// The data picker's Edit row for the chip it was opened on: it says where the
// value is kept ("Edit services in Content Collections") and opens that place,
// with a tooltip naming the destination and the file. Beside it, when the row
// goes somewhere other than code, a small `{}` keeps the code one press away.
// Both are buttons, so Tab reaches them and Enter or Space presses them.

import type { ReactNode } from 'react';
import { ContentCollectionIcon } from '../../../ui/ElementIcons';
import { CodeIcon, FileIcon, PayloadIcon, SanityIcon } from '../../../ui/Icons';
import TipAnchor from '../../../ui/TipAnchor';
import type { DataEditIcon, DataEditOffer } from './dataHomeOffer';
import './dataEditRow.css';
import { CodeBraceButton } from '../../../ui/CodeBraceButton';

export interface DataEditRowProps {
  readonly offer: DataEditOffer;
  readonly onEdit: () => void;
  /** The code that makes the value, when the row itself goes elsewhere; absent, no `{}` is drawn. */
  readonly showCode?: { readonly label: string; readonly onShow: () => void } | undefined;
}

export function DataEditRow({ offer, onEdit, showCode }: DataEditRowProps) {
  return (
    <div className="dp-edit">
      <TipAnchor text={offer.tooltip} className="dp-edit-tip dp-edit-tip-main">
        <button
          type="button"
          className="dp-edit-main"
          data-edit-icon={offer.icon}
          // The field keeps its caret: the picker closes on the press, not on the focus moving.
          onMouseDown={(event) => event.preventDefault()}
          onClick={onEdit}
        >
          {iconOf(offer.icon)}
          <span className="dp-edit-label">{offer.label}</span>
        </button>
      </TipAnchor>
      {showCode !== undefined && (
        <CodeBraceButton
          className="dp-edit-code"
          label={showCode.label}
          // The field keeps its caret: the picker closes on the press, not on the focus moving.
          onMouseDown={(event) => event.preventDefault()}
          onClick={showCode.onShow}
        />
      )}
    </div>
  );
}

function iconOf(icon: DataEditIcon): ReactNode {
  switch (icon) {
    case 'collection':
      return <ContentCollectionIcon size={12} />;
    case 'frontmatter':
    case 'code':
      // The Navigator's Frontmatter row is drawn with the code icon, so the row going there carries it too.
      return <CodeIcon size={12} />;
    case 'sanity':
      return <SanityIcon size={12} />;
    case 'payload':
      return <PayloadIcon size={12} />;
    case 'file':
      return <FileIcon size={12} />;
    default: {
      const exhaustive: never = icon;
      return exhaustive;
    }
  }
}
