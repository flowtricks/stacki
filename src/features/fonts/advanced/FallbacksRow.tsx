// Fallbacks: the ordered list of fonts the browser uses while this one loads or when it is missing. Each is a row
// drawn in its own font that is dragged to a new place (the shared insertion line shows where it lands; from the
// keyboard its grip lifts it and the arrow keys move it, ReorderGrip.tsx) or taken out. One searchable picker adds a generic family or a font nearly every computer has, and
// its last row takes any other font name. A line drawn in the fallbacks alone shows what readers see before the
// font arrives. The list is a draft until "Review changes". An empty list is Astro's "no fallbacks"; not
// writing the key keeps Astro's default (`sans-serif`).
import { useState } from 'react';
import { useTranslate } from '../../../lib/i18n/useTranslate';
import Dropdown from '../../../ui/Dropdown';
import { CloseIcon } from '../../../ui/Icons';
import ReorderGrip from '../../../ui/ReorderGrip';
import useListReorder from '../../../ui/useListReorder';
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
  const values = draft !== undefined && sameList(draft.from, written) ? draft.values : written;
  const change = (next: readonly string[]): void => setDraft({ from: written, values: next });
  const problem = fallbacksDraftProblem(values);
  const choices = fallbackChoices(values);
  // A drop names the gap the row lands in, counted before it leaves its place.
  const move = (source: number, gap: number): void => change(reordered(values, source, gap > source ? gap - 1 : gap));
  const reorder = useListReorder({ count: values.length, onMove: move, disabled: !editable });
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
          <div key={value} {...reorder.rowProps(index)} className={`fonts-fallback ${reorder.rowClass(index)}`} role="listitem" data-fallback={value}>
            {editable && <ReorderGrip className="fonts-fallback-grip" label={value} index={index} count={values.length} disabled={!editable} onMove={move} />}
            <span className="fonts-fallback-name" style={{ fontFamily: fallbackStack([value]) }}>
              {value}
            </span>
            {editable && (
              <span className="fonts-fallback-tools">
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
