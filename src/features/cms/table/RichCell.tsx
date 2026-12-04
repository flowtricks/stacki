// A cell whose value is markup (long text, rich text, a string with tags) drawn
// as it reads, the way the prop panel's list rows draw it: italic as italic, a
// link in the link colour, a line break as a small mark, a component as a chip.
// The shared RichPreview does the drawing from its allowlist, so nothing in a
// value reaches the DOM as markup. The table's own tips (TableTips.tsx) show its
// plain words when the cell is cut short, so the preview shows no tip of its own.
//
// A value without markup keeps the plain line (PreviewText) it always had, so
// a column of words looks exactly as it did. Only the start of a long value is
// read: a cell shows one line (or a tall row's few), and reading a whole body
// for every drawn row would cost a scroll its frame.
import { assert } from '../../../../shared/core/assert';
import RichPreview, { hasRichMarkup } from '../../../ui/richPreview/RichPreview';
import { PreviewText } from './CellParts';
import { TABLE_LIMITS } from './tableLimits';

/** A value as its cell draws it: rendered when it holds markup, else the plain line. */
export function RichCellText(props: { readonly source: string }) {
  const source = richCellSource(props.source);
  if (!hasRichMarkup(source)) {
    return <PreviewText text={source} />;
  }
  assert(source.length > 0, 'RichCellText: a value with markup has characters');
  return (
    <span className="cms-table-text cms-table-rich">
      <RichPreview source={source} tip="host" />
    </span>
  );
}

/** The part of a value a cell reads: its start, up to the table's bound. */
export function richCellSource(value: string): string {
  const source = value.length > TABLE_LIMITS.previewSourceCharsMax ? value.slice(0, TABLE_LIMITS.previewSourceCharsMax) : value;
  assert(source.length <= TABLE_LIMITS.previewSourceCharsMax, 'richCellSource: a cell reads a bounded start of its value');
  return source;
}
