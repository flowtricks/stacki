// The advanced settings that are a set of names: `subsets` (the provider's character sets, from the catalog when
// known, each with a plain-words tip such as "English and most Western European languages") and `formats` (the file
// formats a remote provider is asked for, only those it serves). Each is a multi-select field (src/ui/DropdownMulti.tsx)
// whose closed line names the choice; closing the menu with a new choice opens Review changes once. The set never
// goes empty (Astro requires at least one): the last chosen row stays, its tip says why.
import type { FontFileFormat } from '../../../../shared/properties/fonts/fontAdvanced';
import type { FontProvider } from '../../../../shared/properties/fonts/fontsContract';
import { useTranslate } from '../../../lib/i18n/useTranslate';
import DropdownMulti from '../../../ui/DropdownMulti';
import { ROW_KEYS, sameList, subsetChoices } from './advancedModel';
import { formatChoices, subsetHint } from './fontChipModel';
import { SettingRow } from './SettingRow';
import { UnsupportedValues } from './SupportNotes';
import { unsupportedOf } from './supportModel';
import { statusOf, valueOr, type RowProps } from './rowProps';

/** Names the closed field lists before it says "+N more". */
const NAMED_MAX = 3;

function listSummary(values: readonly string[], more: (count: number) => string): string {
  const named = values.slice(0, NAMED_MAX).join(', ');
  return values.length > NAMED_MAX ? `${named} ${more(values.length - NAMED_MAX)}` : named;
}

export function SubsetsRow({ setting, editable, version, send, end, support }: RowProps<readonly string[]>) {
  const translate = useTranslate();
  // Astro asks for latin when nothing is written.
  const written = valueOr(setting, ['latin']);
  // Only the character sets the family ships, once that is known; a written one it lacks is flagged below.
  const offer = support.subsets;
  const choices = subsetChoices(offer.kind === 'known' ? offer.values : undefined, written);
  const missing = setting.kind === 'value' ? unsupportedOf(offer, written) : [];
  const label = translate(ROW_KEYS.subsets.label);
  return (
    <SettingRow name="subsets" status={statusOf(setting)} version={version} layout="field" end={end}>
      <DropdownMulti<string>
        ariaLabel={label}
        values={written}
        options={choices.map((choice) => {
          const hint = subsetHint(choice);
          return hint === undefined ? { value: choice, label: choice } : { value: choice, label: choice, title: translate(hint) };
        })}
        disabled={!editable}
        searchable={choices.length > 8}
        summary={(chosen) => listSummary(chosen, (count) => translate('fonts.card.plusMore', { count }))}
        lockedReason={(draft, value) => (draft.length === 1 && draft[0] === value ? translate('fonts.advanced.lastChoice') : undefined)}
        onChange={(chosen) => {
          if (!sameList(chosen, written)) {
            send({ key: 'subsets', value: chosen });
          }
        }}
      />
      <UnsupportedValues
        items={missing.map((subset) => ({ key: subset, name: subset }))}
        editable={editable}
        onRemove={(subset) => {
          const kept = written.filter((each) => each !== subset);
          send({ key: 'subsets', value: kept.length === 0 ? undefined : kept });
        }}
      />
    </SettingRow>
  );
}

export function FormatsRow({ setting, editable, version, send, provider, end }: RowProps<readonly FontFileFormat[]> & { readonly provider: FontProvider }) {
  const translate = useTranslate();
  // Astro asks for WOFF2 when nothing is written.
  const written = valueOr<readonly FontFileFormat[]>(setting, ['woff2']);
  const choices = formatChoices(provider, written);
  return (
    <SettingRow name="formats" status={statusOf(setting)} version={version} layout="field" end={end}>
      <DropdownMulti<FontFileFormat>
        ariaLabel={translate(ROW_KEYS.formats.label)}
        values={written}
        options={choices.map((choice) =>
          choice === 'woff2' ? { value: choice, label: choice, title: translate('fonts.advanced.formatWoff2') } : { value: choice, label: choice },
        )}
        disabled={!editable}
        summary={(chosen) => chosen.join(', ')}
        lockedReason={(draft, value) => (draft.length === 1 && draft[0] === value ? translate('fonts.advanced.lastChoice') : undefined)}
        onChange={(chosen) => {
          if (!sameList(chosen, written)) {
            send({ key: 'formats', value: chosen });
          }
        }}
      />
    </SettingRow>
  );
}
