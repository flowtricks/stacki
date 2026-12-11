// The sample's first items as the site will read them: one column per field found (nested objects one level deep as
// their own fields), each with a switch to keep it, a type Dropdown that starts on the guess, and its key in code as a
// tooltip. The page address field sits on the accent fill and cannot be left out. The box scrolls both ways and keeps
// its scrollbar's room; a reply with many fields draws more columns as the box is scrolled to its end, and until a
// sample arrives, skeleton rows hold the place.

import type { RestFieldType } from '../../../../../shared/properties/cmsSources/rest/restDetect';
import type { RestPreview } from '../../../../../shared/properties/cmsSources/rest/restSourceContract';
import { useTranslate } from '../../../../lib/i18n/useTranslate';
import Dropdown from '../../../../ui/Dropdown';
import { useGrowingSlice } from '../../../../ui/growingSlice';
import { SkeletonRows } from '../../../../ui/Skeleton';
import { Switch } from '../../../../ui/Switch';
import TipAnchor from '../../../../ui/TipAnchor';
import { restTypeOptions } from './restLabels';
import { typeOf, type RestStepState } from './restStepModel';

const COLUMN_BATCH = 60;

export function RestFieldsPreview(props: {
  readonly state: RestStepState;
  readonly preview: RestPreview | undefined;
  readonly busy: boolean;
  readonly onKeep: (key: string, keep: boolean) => void;
  readonly onType: (key: string, type: RestFieldType) => void;
}) {
  const translate = useTranslate();
  const { preview, state } = props;
  const slice = useGrowingSlice(preview === undefined ? '' : `${preview.host}/${preview.itemsPath}`, preview?.fields.length ?? 0, COLUMN_BATCH);
  if (preview === undefined || props.busy) {
    return props.busy ? (
      <div className="csv-preview" aria-busy="true">
        <SkeletonRows count={4} />
      </div>
    ) : undefined;
  }
  const fields = preview.fields.slice(0, slice.shown);
  const dropped = new Set(state.dropped);
  return (
    <div className="csv-field">
      <span className="csv-field-label">{translate('cmsRest.step.preview', { count: preview.itemCount })}</span>
      <div ref={slice.rootRef} className="csv-preview rest-preview" role="region" aria-label={translate('cmsRest.step.fields')}>
        <table>
          <thead>
            <tr>
              {fields.map((field) => {
                const address = field.key === state.idField;
                const kept = address || !dropped.has(field.key);
                return (
                  <th key={field.key} className={`${address ? 'is-address' : ''}${kept ? '' : ' is-dropped'}`} scope="col">
                    <span className="rest-field-head">
                      <Switch
                        label={translate('cmsRest.step.fieldKeep', { field: field.label })}
                        checked={kept}
                        disabled={address}
                        onToggle={() => props.onKeep(field.key, !kept)}
                      />
                      <TipAnchor text={translate('cmsRest.step.fieldKey', { key: field.key })}>
                        <span className="csv-preview-name">{field.label}</span>
                      </TipAnchor>
                    </span>
                    <Dropdown<RestFieldType>
                      ariaLabel={translate('cmsRest.step.typeOf', { field: field.label })}
                      value={typeOf(state, field)}
                      options={restTypeOptions(field.kind, translate)}
                      disabled={!kept}
                      onChange={(type) => props.onType(field.key, type)}
                      className="csv-preview-type"
                    />
                  </th>
                );
              })}
              {slice.more && <th ref={slice.sentinelRef} aria-hidden="true" />}
            </tr>
          </thead>
          <tbody>
            {preview.rows.map((row, rowIndex) => (
              <tr key={rowIndex}>
                {fields.map((field, column) => (
                  <td
                    key={field.key}
                    className={`${field.key === state.idField ? 'is-address' : ''}${dropped.has(field.key) && field.key !== state.idField ? ' is-dropped' : ''}`}
                  >
                    {row[column] ?? ''}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
