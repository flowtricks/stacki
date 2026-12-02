// Fallbacks: the ordered list of fonts the browser uses while this one loads or when it is missing. Each is a
// row that can move up or down or be taken out; a generic family is added from the dropdown, any other name is
// typed (checked as a family name, each once). The list is a draft until "Review changes". An empty list is
// Astro's "no fallbacks"; not writing the key keeps Astro's default (`sans-serif`).
import { useState } from 'react';
import { FALLBACK_GENERICS, isFallbackName } from '../../../../shared/properties/fonts/fontAdvanced';
import { FONT_LIMITS } from '../../../../shared/properties/fonts/fontLimits';
import { useTranslate } from '../../../lib/i18n/useTranslate';
import Dropdown from '../../../ui/Dropdown';
import { ChevronDownIcon, ChevronUpIcon, CloseIcon, PlusIcon } from '../../../ui/Icons';
import TipAnchor from '../../../ui/TipAnchor';
import { DRAFT_PROBLEM_KEYS, fallbacksDraftProblem, sameList } from './advancedModel';
import { DraftReview, SettingRow } from './SettingRow';
import { statusOf, valueOr, type RowProps } from './rowProps';

/** Astro's default when `fallbacks` is not written. */
const ASTRO_DEFAULT: readonly string[] = ['sans-serif'];
const PICK = '';

function moved(values: readonly string[], index: number, step: -1 | 1): readonly string[] {
  const target = index + step;
  if (target < 0 || target >= values.length) {
    return values;
  }
  const next = [...values];
  const [item] = next.splice(index, 1);
  if (item !== undefined) {
    next.splice(target, 0, item);
  }
  return next;
}

export function FallbacksRow({ setting, editable, version, send }: RowProps<readonly string[]>) {
  const translate = useTranslate();
  const written = valueOr(setting, ASTRO_DEFAULT);
  const [draft, setDraft] = useState<{ readonly from: readonly string[]; readonly values: readonly string[] } | undefined>(undefined);
  const [typed, setTyped] = useState('');
  const values = draft !== undefined && sameList(draft.from, written) ? draft.values : written;
  const change = (next: readonly string[]): void => setDraft({ from: written, values: next });
  const problem = fallbacksDraftProblem(values);
  const full = values.length >= FONT_LIMITS.valuesMax;
  const typedName = typed.trim();
  const typedProblem =
    typedName.length === 0
      ? undefined
      : !isFallbackName(typedName)
        ? 'invalid'
        : values.some((each) => each.toLowerCase() === typedName.toLowerCase())
          ? 'duplicate'
          : undefined;
  const generics = FALLBACK_GENERICS.filter((generic) => !values.includes(generic));
  return (
    <SettingRow
      name="fallbacks"
      status={statusOf(setting)}
      version={version}
      editable={editable}
      layout="stacked"
      onReset={() => send({ key: 'fallbacks', value: undefined })}
    >
      <div className="fonts-fallbacks" role="list" aria-label={translate('fonts.advanced.fallbacks')}>
        {values.length === 0 && <span className="seo-muted">{translate('fonts.advanced.noFallbacks')}</span>}
        {values.map((value, index) => (
          <div key={value} className="fonts-fallback" role="listitem" data-fallback={value}>
            <span className="fonts-fallback-name" style={{ fontFamily: value }}>
              {value}
            </span>
            {editable && (
              <span className="fonts-fallback-tools">
                <button
                  type="button"
                  className="seo-icon-button"
                  aria-label={translate('fonts.advanced.moveUp', { name: value })}
                  disabled={index === 0}
                  onClick={() => change(moved(values, index, -1))}
                >
                  <ChevronUpIcon size={12} />
                </button>
                <button
                  type="button"
                  className="seo-icon-button"
                  aria-label={translate('fonts.advanced.moveDown', { name: value })}
                  disabled={index === values.length - 1}
                  onClick={() => change(moved(values, index, 1))}
                >
                  <ChevronDownIcon size={12} />
                </button>
                <button
                  type="button"
                  className="seo-icon-button"
                  aria-label={translate('fonts.advanced.removeValue', { name: value })}
                  onClick={() => change(values.filter((each) => each !== value))}
                >
                  <CloseIcon size={12} />
                </button>
              </span>
            )}
          </div>
        ))}
      </div>
      {editable && (
        <div className="fonts-setting-add">
          <Dropdown<string>
            ariaLabel={translate('fonts.advanced.addGeneric')}
            className="fonts-generic-pick"
            value={PICK}
            disabled={full || generics.length === 0}
            options={[{ value: PICK, label: translate('fonts.advanced.addGeneric') }, ...generics.map((generic) => ({ value: generic, label: generic }))]}
            onChange={(generic) => {
              if (generic !== PICK) {
                change([...values, generic]);
              }
            }}
          />
          <TipAnchor text={typedProblem === undefined ? undefined : translate(DRAFT_PROBLEM_KEYS[typedProblem])} className="fonts-setting-input">
            <input
              type="text"
              value={typed}
              maxLength={FONT_LIMITS.nameCharsMax}
              aria-invalid={typedProblem !== undefined}
              aria-label={translate('fonts.advanced.addName')}
              placeholder={translate('fonts.advanced.addName')}
              onChange={(event) => setTyped(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && typedName.length > 0 && typedProblem === undefined && !full) {
                  change([...values, typedName]);
                  setTyped('');
                }
              }}
            />
          </TipAnchor>
          <button
            type="button"
            className="seo-icon-button"
            aria-label={translate('fonts.advanced.addValue')}
            disabled={typedName.length === 0 || typedProblem !== undefined || full}
            onClick={() => {
              change([...values, typedName]);
              setTyped('');
            }}
          >
            <PlusIcon size={12} />
          </button>
          <DraftReview
            problem={problem === undefined ? undefined : translate(DRAFT_PROBLEM_KEYS[problem])}
            changed={!sameList(values, written)}
            onReview={() => send({ key: 'fallbacks', value: values })}
          />
        </div>
      )}
    </SettingRow>
  );
}
