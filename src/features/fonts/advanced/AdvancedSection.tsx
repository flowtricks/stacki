// "Advanced", closed by default: the settings of Astro's font API beyond weights and styles, one row each, only
// those the font's provider takes in the installed Astro (advancedModel.ts). Each edit is one key of the
// font's astro.config entry, previewed as Review changes and written as one undo step; a value written as code
// stays "Set in code", and the `{}` view is the way to it.
import { useState } from 'react';
import type { AdvancedEdit, AdvancedKey } from '../../../../shared/properties/fonts/fontAdvanced';
import { useTranslate } from '../../../lib/i18n/useTranslate';
import { ChevronDownIcon, ChevronRightIcon } from '../../../ui/Icons';
import { catalogOf, type CardContext, type Family } from '../card/cardContext';
import { advancedAction, advancedRows } from './advancedModel';
import { FallbacksRow } from './FallbacksRow';
import { DisplayRow, OptimizedFallbacksRow, StretchRow } from './ChoiceRows';
import { FormatsRow, SubsetsRow, UnicodeRangeRow } from './ChipRows';
import { ProviderRow } from './ProviderRow';
import { TagSettingsRow, VariableAxesRow } from './TagRows';

function Row({
  name,
  context,
  family,
  send,
}: {
  readonly name: AdvancedKey;
  readonly context: CardContext;
  readonly family: Family;
  readonly send: (edit: AdvancedEdit) => void;
}) {
  const advanced = family.advanced;
  const shared = { editable: context.canChange, version: context.state.support.version, send };
  switch (name) {
    case 'fallbacks':
      return <FallbacksRow setting={advanced.fallbacks} {...shared} />;
    case 'optimizedFallbacks':
      return <OptimizedFallbacksRow setting={advanced.optimizedFallbacks} {...shared} />;
    case 'display':
      return <DisplayRow setting={advanced.display} {...shared} />;
    case 'subsets':
      return <SubsetsRow setting={advanced.subsets} catalogSubsets={catalogOf(context, family)?.subsets} {...shared} />;
    case 'formats':
      return <FormatsRow setting={advanced.formats} {...shared} />;
    case 'unicodeRange':
      return <UnicodeRangeRow setting={advanced.unicodeRange} {...shared} />;
    case 'featureSettings':
      return <TagSettingsRow name="featureSettings" setting={advanced.featureSettings} {...shared} />;
    case 'variationSettings':
      return <TagSettingsRow name="variationSettings" setting={advanced.variationSettings} {...shared} />;
    case 'stretch':
      return <StretchRow setting={advanced.stretch} {...shared} />;
    case 'variableAxis':
      return <VariableAxesRow setting={advanced.variableAxis} {...shared} />;
    default: {
      const exhaustive: never = name;
      return exhaustive;
    }
  }
}

export function AdvancedSection({ context, family }: { readonly context: CardContext; readonly family: Family }) {
  const translate = useTranslate();
  const [open, setOpen] = useState(false);
  const rows = advancedRows(family);
  const Chevron = open ? ChevronDownIcon : ChevronRightIcon;
  const send = (edit: AdvancedEdit): void => context.act(advancedAction(translate, context, family, edit));
  return (
    <div className="fonts-advanced-section" data-section="advanced">
      <button type="button" className="fonts-disclosure" aria-expanded={open} data-advanced-toggle="" onClick={() => setOpen(!open)}>
        <Chevron size={12} />
        {translate('fonts.advanced.title')}
      </button>
      {open && (
        <div className="fonts-settings" data-advanced-rows="">
          <ProviderRow context={context} family={family} />
          {rows.map((name) => (
            <Row key={name} name={name} context={context} family={family} send={send} />
          ))}
        </div>
      )}
    </div>
  );
}
