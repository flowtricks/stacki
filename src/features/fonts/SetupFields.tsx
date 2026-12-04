// The choices every new font shares: its name (typed for an upload when the files carry none), the backup
// shown while it loads, where its `<Font>` tag goes, whether it loads early, and, under Advanced, the CSS
// variable styles use for it. Each choice explains itself in a tip.
import { useState } from 'react';
import { cssVariableFor, FALLBACKS, type Fallback } from '../../../shared/properties/fonts/fontNames';
import type { FontsState } from '../../../shared/properties/fonts/fontsContract';
import { useTranslate } from '../../lib/i18n/useTranslate';
import Dropdown from '../../ui/Dropdown';
import InfoHint from '../../ui/InfoHint';
import { ChevronDownIcon, ChevronRightIcon } from '../../ui/Icons';
import SegSwitch from '../../ui/SegSwitch';
import { variableOf, type AddDraft } from './addFontModel';

type Update = (change: (current: AddDraft) => AddDraft) => void;

const NO_TAG = '';

/** `replace` keeps the font's own variable and `<Font>` tags, so only its name and backup are asked. */
export function SetupFields({
  state,
  draft,
  update,
  mode,
}: {
  readonly state: FontsState;
  readonly draft: AddDraft;
  readonly update: Update;
  readonly mode: 'add' | 'replace';
}) {
  const translate = useTranslate();
  const [advanced, setAdvanced] = useState(draft.cssVariable !== undefined);
  const fallbacks = FALLBACKS.map((value) => ({
    value,
    label: translate(value === 'sans-serif' ? 'fonts.setup.sans' : value === 'serif' ? 'fonts.setup.serif' : 'fonts.setup.mono'),
  }));
  const heads = [
    ...state.heads.map((head) => ({
      value: head.file,
      label: head.file,
      description: translate('fonts.setup.headPages', { count: head.pages }),
    })),
    { value: NO_TAG, label: translate('fonts.setup.noTag'), description: translate('fonts.setup.noTagHelp') },
  ];
  const Chevron = advanced ? ChevronDownIcon : ChevronRightIcon;
  return (
    <div className="fonts-fields">
      {draft.source === 'upload' && (
        <label className="fonts-field">
          <span className="fonts-label">
            {translate('fonts.setup.family')}
            <InfoHint text={translate('fonts.setup.familyHelp')} />
          </span>
          <input
            type="text"
            value={draft.family}
            maxLength={100}
            onChange={(event) => {
              const family = event.target.value;
              update((current) => ({ ...current, family }));
            }}
          />
        </label>
      )}
      <div className="fonts-field">
        <span className="fonts-label">
          {translate('fonts.setup.fallback')}
          <InfoHint text={translate('fonts.setup.fallbackHelp')} />
        </span>
        <Dropdown<Fallback>
          ariaLabel={translate('fonts.setup.fallback')}
          value={draft.fallback}
          options={fallbacks}
          onChange={(fallback) => update((current) => ({ ...current, fallback }))}
        />
      </div>
      {mode === 'add' && (
        <>
          <div className="fonts-field">
            <span className="fonts-label">
              {translate('fonts.setup.head')}
              <InfoHint text={translate('fonts.setup.headHelp')} />
            </span>
            <Dropdown<string>
              ariaLabel={translate('fonts.setup.head')}
              value={draft.head ?? NO_TAG}
              options={heads}
              optionLayout="stacked"
              onChange={(head) => update((current) => ({ ...current, head: head === NO_TAG ? undefined : head }))}
            />
          </div>
          <div className="fonts-field">
            <span className="fonts-label">
              {translate('fonts.setup.preload')}
              <InfoHint text={translate('fonts.setup.preloadHelp')} />
            </span>
            <SegSwitch
              options={[
                { value: true, label: translate('config.choice.on') },
                { value: false, label: translate('config.choice.off') },
              ]}
              current={draft.preload}
              onPick={(preload) => update((current) => ({ ...current, preload }))}
            />
          </div>
        </>
      )}
      {mode === 'add' && (
        <button type="button" className="fonts-advanced" aria-expanded={advanced} onClick={() => setAdvanced(!advanced)}>
          <Chevron size={12} />
          {translate('fonts.setup.advanced')}
        </button>
      )}
      {mode === 'add' && advanced && (
        <label className="fonts-field">
          <span className="fonts-label">
            {translate('fonts.setup.variable')}
            <InfoHint text={translate('fonts.setup.variableHelp')} />
          </span>
          <input
            type="text"
            className="fonts-mono"
            value={variableOf(draft)}
            maxLength={100}
            placeholder={cssVariableFor(draft.family)}
            onChange={(event) => {
              const variable = event.target.value;
              update((current) => ({ ...current, cssVariable: variable }));
            }}
          />
        </label>
      )}
    </div>
  );
}
