// The small pieces a cell's preview is made of, shared by every source so a
// local list and a CMS's tags read alike: a line of text, chips with a count
// of the rest, a switch's state, a colour's swatch, a count of entries.
import type { ReactNode } from 'react';
import { useTranslate } from '../../../lib/i18n/useTranslate';
import { TABLE_LIMITS } from './tableLimits';

/** A value as one line, cut short: the editor holds the rest. */
export function PreviewText(props: { readonly text: string; readonly dim?: boolean | undefined }) {
  const line = props.text.replace(/\s+/g, ' ').trim().slice(0, TABLE_LIMITS.previewCharsMax);
  if (line === '') {
    return <EmptyCell />;
  }
  return <span className={`cms-table-text${props.dim === true ? ' is-dim' : ''}`}>{line}</span>;
}

export function EmptyCell() {
  return <span className="cms-table-empty-value" aria-hidden="true" />;
}

/** The first few entries as chips, and how many more there are. */
export function Chips(props: { readonly labels: readonly ReactNode[]; readonly count: number }) {
  const translate = useTranslate();
  if (props.count === 0) {
    return <EmptyCell />;
  }
  const shown = props.labels.slice(0, TABLE_LIMITS.previewChipsMax);
  const more = props.count - shown.length;
  return (
    <span className="cms-table-chips">
      {shown.map((label, index) => (
        <span key={index} className="cms-table-chip">
          {label}
        </span>
      ))}
      {more > 0 && <span className="cms-table-chip is-more">{translate('cms.table.more', { count: more })}</span>}
    </span>
  );
}

/** A count of entries in a repeater or a list of groups: "3 items". */
export function CountCell(props: { readonly count: number }) {
  const translate = useTranslate();
  if (props.count === 0) {
    return <EmptyCell />;
  }
  return <span className="cms-table-chip is-count">{translate('cms.itemCount', { count: props.count })}</span>;
}

export function SwitchCell(props: { readonly on: boolean }) {
  const translate = useTranslate();
  return (
    <span
      className={`cms-table-switch${props.on ? ' is-on' : ''}`}
      role="img"
      aria-label={translate(props.on ? 'cmsRemote.common.yes' : 'cmsRemote.common.no')}
    >
      <span className="cms-table-switch-knob" />
    </span>
  );
}

export function ColorCell(props: { readonly color: string }) {
  if (props.color.trim() === '') {
    return <EmptyCell />;
  }
  return (
    <span className="cms-table-color">
      <span className="cms-table-swatch" style={{ background: props.color }} />
      <span className="cms-table-text">{props.color}</span>
    </span>
  );
}

/** Markup read as the words a person sees, for a one-line preview of rich text. */
export function plainText(html: string): string {
  return html
    .slice(0, TABLE_LIMITS.previewCharsMax * 8)
    .replace(/<[^>]*>/g, ' ')
    .replace(/&(nbsp|amp|lt|gt);/g, (_entity: string, name: string) => PLAIN_ENTITIES[name] ?? '');
}

// The entities a preview decodes, in one pass: decoding `&amp;` before the others would turn `&amp;lt;` (the text
// `&lt;`) into `<`, a second decoding of what the first produced.
const PLAIN_ENTITIES: Readonly<Record<string, string>> = { nbsp: ' ', amp: '&', lt: '<', gt: '>' };
