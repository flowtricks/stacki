// Fallbacks: the ordered list of fonts the browser uses while this one loads or when it is missing. Each is a row
// drawn in its own font that can be dragged to a new place (the up and down buttons do the same from the
// keyboard) or taken out. One searchable picker adds a generic family or a font nearly every computer has, and
// its last row takes any other font name. A line drawn in the fallbacks alone shows what readers see before the
// font arrives. The list is a draft until "Review changes". An empty list is Astro's "no fallbacks"; not
// writing the key keeps Astro's default (`sans-serif`).
import { useState } from 'react';
import { useTranslate } from '../../../lib/i18n/useTranslate';
import Dropdown from '../../../ui/Dropdown';
import { ChevronDownIcon, ChevronUpIcon, CloseIcon, DragIcon } from '../../../ui/Icons';
import { DRAFT_PROBLEM_KEYS, fallbacksDraftProblem, sameList } from './advancedModel';
import { fallbackChoices, fallbackStack, reordered, typedFallbackProblem } from './fallbackModel';
import { DraftReview, SettingRow } from './SettingRow';
import { statusOf, valueOr, type RowProps } from './rowProps';

/** Astro's default when `fallbacks` is not written. */
const ASTRO_DEFAULT: readonly string[] = ['sans-serif'];
const PICK = '';

export function FallbacksRow({ setting, editable, version, send, sampleText }: RowProps<readonly string[]> & { readonly sampleText: string }) {
  const translate = useTranslate();
  const written = valueOr(setting, ASTRO_DEFAULT);
  const [draft, setDraft] = useState<{ readonly from: readonly string[]; readonly values: readonly string[] } | undefined>(undefined);
  const [dragged, setDragged] = useState<number | undefined>(undefined);
  const values = draft !== undefined && sameList(draft.from, written) ? draft.values : written;
  const change = (next: readonly string[]): void => setDraft({ from: written, values: next });
  const problem = fallbacksDraftProblem(values);
  const choices = fallbackChoices(values);
  const add = (name: string): void => {
    if (typedFallbackProblem(values, name) === undefined) {
      change([...values, name.trim()]);
    }
  };
  return (
    <SettingRow name="fallbacks" status={statusOf(setting)} version={version} layout="stacked">
      <div className="fonts-fallbacks" role="list" aria-label={translate('fonts.advanced.fallbacks')}>
        {values.length === 0 && <span className="fonts-quiet">{translate('fonts.advanced.noFallbacks')}</span>}
        {values.map((value, index) => (
          <div
            key={value}
            className={dragged === index ? 'fonts-fallback is-dragged' : 'fonts-fallback'}
            role="listitem"
            data-fallback={value}
            draggable={editable}
            onDragStart={(event) => {
              event.dataTransfer.setData('text/plain', value);
              setDragged(index);
            }}
            onDragOver={(event) => {
              if (dragged !== undefined) {
                event.preventDefault();
              }
            }}
            onDrop={(event) => {
              event.preventDefault();
              if (dragged !== undefined) {
                change(reordered(values, dragged, index));
              }
              setDragged(undefined);
            }}
            onDragEnd={() => setDragged(undefined)}
          >
            {editable && (
              <span className="fonts-fallback-grip" aria-hidden="true">
                <DragIcon size={12} />
              </span>
            )}
            <span className="fonts-fallback-name" style={{ fontFamily: fallbackStack([value]) }}>
              {value}
            </span>
            {editable && (
              <span className="fonts-fallback-tools">
                <button
                  type="button"
                  className="fonts-icon-button"
                  aria-label={translate('fonts.advanced.moveUp', { name: value })}
                  disabled={index === 0}
                  onClick={() => change(reordered(values, index, index - 1))}
                >
                  <ChevronUpIcon size={12} />
                </button>
                <button
                  type="button"
                  className="fonts-icon-button"
                  aria-label={translate('fonts.advanced.moveDown', { name: value })}
                  disabled={index === values.length - 1}
                  onClick={() => change(reordered(values, index, index + 1))}
                >
                  <ChevronDownIcon size={12} />
                </button>
                <button
                  type="button"
                  className="fonts-icon-button"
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
      <div
        className="fonts-fallback-preview"
        aria-label={translate('fonts.advanced.fallbackPreview')}
        data-fallback-preview=""
        style={{ fontFamily: fallbackStack(values) }}
      >
        {sampleText.length > 0 ? sampleText : translate('fonts.card.samplePlaceholder')}
      </div>
      {editable && (
        <div className="fonts-setting-add">
          <Dropdown<string>
            ariaLabel={translate('fonts.advanced.fallbackPick')}
            className="fonts-fallback-pick"
            value={PICK}
            searchable
            searchPlaceholder={translate('fonts.advanced.fallbackSearch')}
            disabled={typedFallbackProblem(values, 'serif') === 'too-many'}
            options={[
              { value: PICK, label: translate('fonts.advanced.fallbackPick'), pinned: true },
              ...choices.map((choice) => ({
                value: choice.name,
                label: choice.name,
                group: translate(choice.kind === 'generic' ? 'fonts.advanced.fallbackGeneric' : 'fonts.advanced.fallbackSystem'),
              })),
            ]}
            createRow={{
              label: translate('fonts.advanced.fallbackCustom'),
              placeholder: translate('fonts.advanced.fallbackCustomPlaceholder'),
              validate: (text) => {
                const typed = typedFallbackProblem(values, text);
                return typed === undefined ? undefined : translate(DRAFT_PROBLEM_KEYS[typed]);
              },
              onCreate: (text) => text.trim(),
            }}
            onChange={(name) => {
              if (name !== PICK) {
                add(name);
              }
            }}
          />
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
