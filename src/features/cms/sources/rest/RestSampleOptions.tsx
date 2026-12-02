// What a sample reply lets the person choose: which list in it holds the items (every array of objects found, with
// its count), the field whose values become page addresses (fields that would repeat or leave gaps say so, and are
// marked on the trigger), the collection's name, and whether to keep a copy of the rows in the project (on without a
// key; off with one, its reason in the tooltip: an API with a key may serve private data).
import type { RestPreview } from '../../../../../shared/properties/cmsSources/rest/restSourceContract';
import { useTranslate } from '../../../../lib/i18n/useTranslate';
import Dropdown, { type DropdownOption } from '../../../../ui/Dropdown';
import { WarningTriangleIcon } from '../../../../ui/Icons';
import { Switch } from '../../../../ui/Switch';
import TipAnchor from '../../../../ui/TipAnchor';
import { CollectionNameField } from '../csv/CsvFileOptions';
import { collectionNameOf, snapshotOn, type RestStepState } from './restStepModel';

export function RestSampleOptions(props: {
  readonly state: RestStepState;
  readonly preview: RestPreview;
  readonly locked: boolean;
  readonly onList: (path: string) => void;
  readonly onChange: (next: Partial<Pick<RestStepState, 'idField' | 'collection' | 'snapshot'>>) => void;
}) {
  const translate = useTranslate();
  const { state, preview } = props;
  const lists: DropdownOption<string>[] = preview.lists.map((list) => ({
    value: list.path,
    label: translate('cmsRest.step.listOption', { path: list.path === '' ? translate('cmsRest.step.listRoot') : list.path, count: list.count }),
  }));
  const fields: DropdownOption<string>[] = preview.fields
    .filter((field) => field.kind === 'value')
    .map((field) => ({
      value: field.key,
      label: field.label,
      ...(preview.addressKeys.includes(field.key) ? {} : { description: translate('cmsRest.step.addressFieldGaps') }),
    }));
  const gaps = state.idField !== undefined && !preview.addressKeys.includes(state.idField);
  const keyed = state.send !== 'none';
  return (
    <>
      <div className="csv-options">
        <div className="csv-field rest-grow">
          <span className="csv-field-label">{translate('cmsRest.step.list')}</span>
          <Dropdown ariaLabel={translate('cmsRest.step.list')} value={preview.itemsPath ?? ''} options={lists} onChange={props.onList} />
        </div>
        <div className="csv-field rest-grow">
          <span className="csv-field-label">{translate('cmsRest.step.addressField')}</span>
          <span className="csv-field-control">
            <Dropdown
              ariaLabel={translate('cmsRest.step.addressField')}
              value={state.idField ?? ''}
              options={fields}
              optionLayout="stacked"
              invalid={state.idField === undefined || gaps}
              onChange={(idField) => props.onChange({ idField })}
            />
            {gaps && (
              <TipAnchor text={translate('cmsRest.step.addressFieldGaps')} className="csv-address-gaps">
                <WarningTriangleIcon size={12} />
              </TipAnchor>
            )}
          </span>
        </div>
      </div>
      <div className="csv-options">
        {props.locked ? (
          <span className="rest-grow" />
        ) : (
          <div className="rest-grow">
            <CollectionNameField
              value={state.collection}
              invalid={collectionNameOf(state.collection) === undefined}
              onChange={(collection) => props.onChange({ collection })}
            />
          </div>
        )}
        <TipAnchor text={translate(keyed ? 'cmsRest.step.snapshotKeyTip' : 'cmsRest.step.snapshotTip')} className="rest-snapshot">
          <label className="ui-switch-row">
            <span className="ui-switch-row-label">{translate('cmsRest.step.snapshot')}</span>
            <Switch
              label={translate('cmsRest.step.snapshot')}
              checked={snapshotOn(state)}
              onToggle={() => props.onChange({ snapshot: snapshotOn(state) ? 'none' : 'save' })}
            />
          </label>
        </TipAnchor>
      </div>
    </>
  );
}
