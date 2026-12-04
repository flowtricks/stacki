// "Advanced", closed by default: the settings of Astro's font API beyond the name, weights, styles and provider the
// card shows first. Opened, they continue the card's one surface as Props-panel fields: the fallbacks first, as a
// field of their own (they are what readers see before the font arrives), then the other settings in a few flat
// plain-words groups (advancedGroups.ts), each a header line with its summary that opens in place. Only the
// settings the font's provider takes in the installed Astro are shown. Each edit is one key of the font's
// astro.config entry, and a group's undo is its written keys together; both are previewed as Review changes and
// written as one undo step. A value written as code stays "Set in code", and the `{}` view is the way to it.
import { useState, type ReactNode } from 'react';
import type { AdvancedEdit, AdvancedKey } from '../../../../shared/properties/fonts/fontAdvanced';
import { useTranslate } from '../../../lib/i18n/useTranslate';
import { ChevronDownIcon, ChevronRightIcon } from '../../../ui/Icons';
import { catalogOf, type CardContext, type Family } from '../card/cardContext';
import { fieldGroup, groupResetAction, groupStatus, groupsFor, needsDisclosure, type ShownGroup } from './advancedGroups';
import { advancedAction, ROW_KEYS } from './advancedModel';
import { fieldSupportOf, hiddenFields, unknownOf, type FieldSupport } from './supportModel';
import { UnknownSupport } from './SupportNotes';
import { useFontCapabilities } from '../useFontCapabilities';
import { AxesRow } from './AxesRow';
import { ChangedMark } from './ChangedMark';
import { DisplayRow, OptimizedFallbacksRow, StretchRow } from './ChoiceRows';
import { FormatsRow, SubsetsRow } from './ChipRows';
import { FallbacksRow } from './FallbacksRow';
import { FeaturesRow } from './FeaturesRow';
import { UnicodeRangeRow } from './UnicodeRangeRow';
import { VariationsRow } from './VariationsRow';
import './advanced.css';

function Row({
  name,
  context,
  family,
  send,
  end,
  support,
}: {
  readonly name: AdvancedKey;
  readonly context: CardContext;
  readonly family: Family;
  readonly send: (edit: AdvancedEdit) => void;
  /** The field's changed mark and undo, at the end of its label line. */
  readonly end: ReactNode;
  readonly support: FieldSupport;
}) {
  const advanced = family.advanced;
  const shared = { editable: context.canChange, version: context.state.support.version, send, end, support };
  switch (name) {
    case 'fallbacks':
      return <FallbacksRow setting={advanced.fallbacks} {...shared} />;
    case 'optimizedFallbacks':
      return <OptimizedFallbacksRow setting={advanced.optimizedFallbacks} {...shared} />;
    case 'display':
      return <DisplayRow setting={advanced.display} {...shared} />;
    case 'subsets':
      return <SubsetsRow setting={advanced.subsets} {...shared} />;
    case 'formats':
      return <FormatsRow setting={advanced.formats} provider={family.provider} {...shared} />;
    case 'unicodeRange':
      return <UnicodeRangeRow setting={advanced.unicodeRange} {...shared} />;
    case 'featureSettings':
      return <FeaturesRow setting={advanced.featureSettings} {...shared} />;
    case 'variationSettings':
      return <VariationsRow setting={advanced.variationSettings} {...shared} />;
    case 'stretch':
      return <StretchRow setting={advanced.stretch} {...shared} />;
    case 'variableAxis':
      return <AxesRow setting={advanced.variableAxis} {...shared} />;
    default: {
      const exhaustive: never = name;
      return exhaustive;
    }
  }
}

export function AdvancedSection({ context, family }: { readonly context: CardContext; readonly family: Family }) {
  const translate = useTranslate();
  const [open, setOpen] = useState(false);
  // The section follows the disclosure rule: with only a few settings, they are shown in place. Counted before what
  // the font supports is known, so the section does not open or close itself once it is.
  const fieldCount = groupsFor(family).reduce((sum, group) => sum + group.shown.length, 0);
  const collapsible = needsDisclosure({ fieldCount, rareAndRisky: false });
  const shown = !collapsible || open;
  // What the font supports, checked once the fields show; fields it is known to lack are left out (supportModel.ts).
  const capabilities = useFontCapabilities(context.host, { cssVariable: family.cssVariable, revision: context.state.revision, wanted: shown });
  const support = fieldSupportOf(capabilities, catalogOf(context, family)?.subsets);
  const hidden = hiddenFields(support, family.advanced);
  const groups = groupsFor(family)
    .map((group) => ({ ...group, shown: group.shown.filter((key) => !hidden.includes(key)) }))
    .filter((group) => group.shown.length > 0);
  const Chevron = open ? ChevronDownIcon : ChevronRightIcon;
  const send = (edit: AdvancedEdit): void => context.act(advancedAction(translate, context, family, edit));
  // Each field carries its own changed mark and undo on its label line, as the Props panel's fields do.
  const markOf = (group: ShownGroup, key: AdvancedKey): ReactNode => {
    const one = fieldGroup(group, key);
    const reset = context.canChange ? groupResetAction(translate, context, family, one) : undefined;
    return (
      <ChangedMark
        status={groupStatus(one, family.advanced)}
        name={translate(ROW_KEYS[key].label)}
        onReset={reset === undefined ? undefined : () => context.act(reset)}
      />
    );
  };
  return (
    <div className="fonts-advanced-section" data-section="advanced">
      {collapsible && (
        <button type="button" className="fonts-disclosure" aria-expanded={open} data-advanced-toggle="" onClick={() => setOpen(!open)}>
          <Chevron size={12} className={open ? undefined : 'icon-mirror-rtl'} />
          {translate('fonts.advanced.title')}
        </button>
      )}
      {shown && (
        <div className="fonts-settings" data-advanced-rows="">
          {/* Said once for the section, not under every field: what could not be checked keeps every choice. */}
          <UnknownSupport offer={unknownOf(support)} />
          {/* Groups are set apart by space alone: no heading repeats what the fields' own labels say. */}
          {groups.map((group) => (
            <div key={group.id} className="fonts-group" data-group={group.id} data-group-body={group.id}>
              {group.shown.map((name) => (
                <Row key={name} name={name} context={context} family={family} send={send} end={markOf(group, name)} support={support} />
              ))}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
