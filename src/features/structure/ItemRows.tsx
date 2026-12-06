// Rows that stand in for one node of the tree, one per item of the loop it is in: a page built from CMS sections
// writes one `<Block>` that renders a different component for each section, and the Navigator lists each section
// as the component it really is (Hero, Section, Cta), in render order. A row the host could not name keeps the tag
// as it was written, muted, with a tooltip saying why. Every row selects and opens the one node: which item it is
// travels with the click (the host's own business), and nothing here is dragged, renamed or deleted, since the
// items come from data, not from markup.

import React from 'react';
import { CustomElementIcon, ElementComponentIcon } from '../../ui/Icons';

export interface NavigatorItemRow {
  /** Unique among the node's rows. */
  readonly key: string;
  readonly label: string;
  /** A component the item resolved to, or the tag as written. */
  readonly kind: 'component' | 'unresolved';
  /** Quiet text after the label: the item's type value. */
  readonly hint: string | undefined;
  readonly tooltip: string | undefined;
  /** The item's place among the copies the canvas draws; undefined for an item that renders nothing. */
  readonly occurrence: number | undefined;
  readonly selected: boolean;
}

export function ItemRows(props: {
  readonly nodeId: string;
  readonly rows: readonly NavigatorItemRow[];
  readonly indent: string;
  readonly depth: number;
  readonly onSelect: (id: string, occurrence: number | undefined) => void;
  readonly onOpen: ((id: string, occurrence: number) => void) | undefined;
  readonly onHover: ((id: string | undefined) => void) | undefined;
}) {
  return (
    <>
      {props.rows.map((row) => (
        <div
          key={row.key}
          className={`structure-node is-item${row.kind === 'component' ? ' is-component' : ' is-unresolved'}${row.selected ? ' selected' : ''}`}
          data-node-id={props.nodeId}
          data-item={row.key}
          data-depth={props.depth}
          data-tooltip={row.tooltip}
          style={{ paddingInlineStart: props.indent }}
          onMouseEnter={() => props.onHover?.(props.nodeId)}
          onMouseLeave={() => props.onHover?.(undefined)}
          onClick={(event) => {
            event.stopPropagation();
            props.onSelect(props.nodeId, row.occurrence);
          }}
          onDoubleClick={(event) => {
            const occurrence = row.occurrence;
            if (row.kind !== 'component' || occurrence === undefined || props.onOpen === undefined) {
              return;
            }
            event.stopPropagation();
            props.onOpen(props.nodeId, occurrence);
          }}
        >
          <span className="drag-handle is-empty" aria-hidden="true" />
          <span className="icon">{row.kind === 'component' ? <ElementComponentIcon size={12} /> : <CustomElementIcon size={12} />}</span>
          <span className="label">{row.label}</span>
          {row.hint !== undefined && <span className="prop-preview">{row.hint}</span>}
        </div>
      ))}
    </>
  );
}
