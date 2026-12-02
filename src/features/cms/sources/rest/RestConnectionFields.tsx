// Where a REST source's items come from: the web address (https only; once a sample arrives, the host it was read
// from is shown in ASCII, so a lookalike name is visible), Get sample, and the key: none, the Authorization header,
// a header the person names, or a query parameter. A typed key is a password field; a key already in `.env` shows
// only "Saved in .env" with Replace, never its value. Why the key is safe is the tooltip on its label.
import { useId } from 'react';
import type { RestKeyPlacement } from '../../../../../shared/properties/cmsSources/rest/restKey';
import { useTranslate } from '../../../../lib/i18n/useTranslate';
import Dropdown from '../../../../ui/Dropdown';
import { LockIcon } from '../../../../ui/Icons';
import TipAnchor from '../../../../ui/TipAnchor';
import { keyPlacementOptions } from './restLabels';
import type { RestStepState } from './restStepModel';

export function RestAddressField(props: {
  readonly url: string;
  readonly host: string | undefined;
  readonly busy: boolean;
  readonly locked: boolean;
  readonly onURL: (url: string) => void;
  readonly onFetch: () => void;
}) {
  const translate = useTranslate();
  const id = useId();
  return (
    <div className="csv-field">
      <TipAnchor text={translate('cmsRest.step.addressTip')}>
        <label className="csv-field-label" htmlFor={id}>
          {translate('cmsRest.step.address')}
        </label>
      </TipAnchor>
      <span className="csv-field-control">
        <input
          id={id}
          type="url"
          inputMode="url"
          spellCheck={false}
          autoComplete="off"
          value={props.url}
          disabled={props.locked}
          placeholder={translate('cmsRest.step.addressPlaceholder')}
          onChange={(event) => props.onURL(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              props.onFetch();
            }
          }}
        />
        <button type="button" disabled={props.busy || props.url.trim() === ''} onClick={props.onFetch}>
          {translate('cmsRest.step.fetch')}
        </button>
      </span>
      {props.host !== undefined && <span className="rest-host">{translate('cmsRest.step.from', { host: props.host })}</span>}
    </div>
  );
}

/** One edit to the key's fields; the rest keep their values. */
interface KeyChange {
  readonly send?: RestStepState['send'];
  readonly keyName?: string;
  readonly keyValue?: string;
  readonly keySaved?: string | undefined;
}

export function RestKeyFields(props: {
  readonly state: RestStepState;
  readonly envName: string;
  readonly onChange: (next: Pick<RestStepState, 'send' | 'keyName' | 'keyValue' | 'keySaved'>) => void;
}) {
  const translate = useTranslate();
  const valueId = useId();
  const { state } = props;
  const named = state.send === 'header' || state.send === 'query';
  const change = (next: KeyChange) => props.onChange({ send: state.send, keyName: state.keyName, keyValue: state.keyValue, keySaved: state.keySaved, ...next });
  return (
    <div className="csv-options rest-key">
      <div className="csv-field">
        <TipAnchor text={translate('cmsRest.step.keyTip', { name: props.envName })}>
          <span className="csv-field-label">{translate('cmsRest.step.key')}</span>
        </TipAnchor>
        <Dropdown<RestKeyPlacement>
          ariaLabel={translate('cmsRest.step.key')}
          value={state.send}
          options={keyPlacementOptions(translate)}
          onChange={(send) => change({ send })}
        />
      </div>
      {named && (
        <label className="csv-field">
          <span className="csv-field-label">{translate(state.send === 'header' ? 'cmsRest.step.keyName.header' : 'cmsRest.step.keyName.query')}</span>
          <input
            value={state.keyName}
            spellCheck={false}
            autoComplete="off"
            placeholder={state.send === 'header' ? 'X-API-Key' : 'key'}
            onChange={(event) => change({ keyName: event.target.value })}
          />
        </label>
      )}
      {state.send !== 'none' && (
        <div className="csv-field rest-key-value">
          <label className="csv-field-label" htmlFor={valueId}>
            {translate('cmsRest.step.keyValue')}
          </label>
          {state.keySaved !== undefined && state.keyValue === '' ? (
            <span className="csv-field-control rest-key-saved">
              <span className="rest-key-saved-mark" id={valueId}>
                <LockIcon size={12} />
                {translate('cmsRest.step.keySaved')}
              </span>
              <button type="button" onClick={() => change({ keySaved: undefined })}>
                {translate('cmsRest.step.keyReplace')}
              </button>
            </span>
          ) : (
            <input
              id={valueId}
              type="password"
              autoComplete="off"
              spellCheck={false}
              value={state.keyValue}
              placeholder={translate('cmsRest.step.keyValuePlaceholder')}
              onChange={(event) => change({ keyValue: event.target.value })}
            />
          )}
        </div>
      )}
    </div>
  );
}
