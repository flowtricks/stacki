// The first rows of a spreadsheet file, as the site will read them: each column's name, its field key in a tooltip,
// and a field type Dropdown that starts on the codec's guess. The page address column sits on the accent fill. A
// cell a spreadsheet app might run as a formula keeps its value and says so in a tooltip. The box scrolls both ways
// and keeps its scrollbar's room, so nothing shifts when the rows arrive; until they do, skeleton rows hold the place.
// A file with many columns draws more of them as the box is scrolled to its end.
import type { CsvFieldType } from '../../../../../shared/properties/cmsSources/csvFields';
import type { TablePreview } from '../../../../../shared/properties/cmsSources/csvSourceContract';
import { useTranslate } from '../../../../lib/i18n/useTranslate';
import { useGrowingSlice } from '../../../../ui/growingSlice';
import Dropdown from '../../../../ui/Dropdown';
import { WarningTriangleIcon } from '../../../../ui/Icons';
import { SkeletonRows } from '../../../../ui/Skeleton';
import TipAnchor from '../../../../ui/TipAnchor';
import { fieldTypeOptions } from './csvLabels';

const COLUMN_BATCH = 60;

export function CsvPreview(props: {
  readonly preview: Extract<TablePreview, { kind: 'table' }> | undefined;
  readonly idColumn: string | undefined;
  readonly typeOf: (column: { readonly name: string; readonly guess: CsvFieldType }) => CsvFieldType;
  readonly onType: (column: string, type: CsvFieldType) => void;
}) {
  const translate = useTranslate();
  const { preview } = props;
  const listKey = preview === undefined ? '' : preview.columns.map((column) => column.name).join('\n');
  const slice = useGrowingSlice(listKey, preview?.columns.length ?? 0, COLUMN_BATCH);
  if (preview === undefined) {
    return (
      <div className="csv-preview" aria-busy="true">
        <SkeletonRows count={4} />
      </div>
    );
  }
  const formulas = new Set(preview.formulaCells.map((cell) => `${cell.row}:${cell.column}`));
  const options = fieldTypeOptions(translate);
  const columns = preview.columns.slice(0, slice.shown);
  return (
    <div ref={slice.rootRef} className="csv-preview" role="region" aria-label={translate('cmsSources.csvStep.preview', { count: preview.rowCount })}>
      <table>
        <thead>
          <tr>
            {columns.map((column) => (
              <th key={column.name} className={column.name === props.idColumn ? 'is-address' : undefined} scope="col">
                <TipAnchor text={translate('cmsSources.csvStep.fieldKey', { key: column.key })}>
                  <span className="csv-preview-name">{column.name}</span>
                </TipAnchor>
                <Dropdown
                  ariaLabel={translate('cmsSources.csvStep.typeOf', { column: column.name })}
                  value={props.typeOf(column)}
                  options={options}
                  onChange={(type) => props.onType(column.name, type)}
                  className="csv-preview-type"
                />
              </th>
            ))}
            {slice.more && <th ref={slice.sentinelRef} aria-hidden="true" />}
          </tr>
        </thead>
        <tbody>
          {preview.rows.map((row, rowIndex) => (
            <tr key={rowIndex}>
              {columns.map((column, columnIndex) => {
                const value = row[columnIndex] ?? '';
                const formula = formulas.has(`${rowIndex}:${columnIndex}`);
                return (
                  <td key={column.name} className={column.name === props.idColumn ? 'is-address' : undefined}>
                    {formula ? (
                      <TipAnchor text={translate('cmsSources.table.formulaTip')} className="csv-formula">
                        <WarningTriangleIcon size={11} />
                        <span>{value}</span>
                      </TipAnchor>
                    ) : (
                      value
                    )}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
