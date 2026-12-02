// "Advanced", closed by default: the settings of Astro's font API beyond weights and styles, in a few plain-words
// groups (advancedGroups.ts), each closed to one summary line until it is opened. Only the settings the font's
// provider takes in the installed Astro are shown. Each edit is one key of the font's astro.config entry, and a
// group's reset is its written keys together; both are previewed as Review changes and written as one undo step.
// A value written as code stays "Set in code", and the `{}` view is the way to it.
import { useState, type ReactNode } from 'react';
import type { AdvancedEdit, AdvancedKey } from '../../../../shared/properties/fonts/fontAdvanced';
import { useTranslate } from '../../../lib/i18n/useTranslate';
import { ChevronDownIcon, ChevronRightIcon, ClockIcon, CompressIcon, GlobeIcon, LayersIcon, SparkleIcon, VariableTextSizeIcon } from '../../../ui/Icons';
import { catalogOf, type CardContext, type Family } from '../card/cardContext';
import { AdvancedGroup } from './AdvancedGroup';
import { groupResetAction, groupStatus, groupsFor, groupSummary, type GroupId } from './advancedGroups';
import { advancedAction } from './advancedModel';
import { AxesRow } from './AxesRow';
import { DisplayRow, OptimizedFallbacksRow, StretchRow } from './ChoiceRows';
import { FormatsRow, SubsetsRow } from './ChipRows';
import { FallbacksRow } from './FallbacksRow';
import { FeaturesRow } from './FeaturesRow';
import { ProviderRow } from './ProviderRow';
import { UnicodeRangeRow } from './UnicodeRangeRow';
import { VariationsRow } from './VariationsRow';
import './advanced.css';

const ICONS: Readonly<Record<GroupId, ReactNode>> = {
  fallbacks: <LayersIcon size={13} />,
  loading: <ClockIcon size={13} />,
  files: <GlobeIcon size={13} />,
  axes: <VariableTextSizeIcon size={13} />,
  features: <SparkleIcon size={13} />,
  width: <CompressIcon size={13} />,
};

function Row({
  name,
  context,
  family,
  stack,
  send,
}: {
  readonly name: AdvancedKey;
  readonly context: CardContext;
  readonly family: Family;
  readonly stack: string;
  readonly send: (edit: AdvancedEdit) => void;
}) {
  const advanced = family.advanced;
  const shared = { editable: context.canChange, version: context.state.support.version, send };
  switch (name) {
    case 'fallbacks':
      return <FallbacksRow setting={advanced.fallbacks} sampleText={context.sampleText} {...shared} />;
    case 'optimizedFallbacks':
      return <OptimizedFallbacksRow setting={advanced.optimizedFallbacks} {...shared} />;
    case 'display':
      return <DisplayRow setting={advanced.display} {...shared} />;
    case 'subsets':
      return <SubsetsRow setting={advanced.subsets} catalogSubsets={catalogOf(context, family)?.subsets} {...shared} />;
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
      return <AxesRow setting={advanced.variableAxis} stack={stack} sampleText={context.sampleText} {...shared} />;
    default: {
      const exhaustive: never = name;
      return exhaustive;
    }
  }
}

export function AdvancedSection({ context, family, stack }: { readonly context: CardContext; readonly family: Family; readonly stack: string }) {
  const translate = useTranslate();
  const [open, setOpen] = useState(false);
  const [openGroups, setOpenGroups] = useState<ReadonlySet<GroupId>>(new Set());
  const groups = groupsFor(family);
  const Chevron = open ? ChevronDownIcon : ChevronRightIcon;
  const send = (edit: AdvancedEdit): void => context.act(advancedAction(translate, context, family, edit));
  // From the latest set, not the one this render saw: taps on several groups before a render each count.
  const toggleGroup = (id: GroupId): void =>
    setOpenGroups((previous) => {
      const next = new Set(previous);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  return (
    <div className="fonts-advanced-section" data-section="advanced">
      <button type="button" className="fonts-disclosure" aria-expanded={open} data-advanced-toggle="" onClick={() => setOpen(!open)}>
        <Chevron size={12} />
        {translate('fonts.advanced.title')}
      </button>
      {open && (
        <div className="fonts-settings" data-advanced-rows="">
          <ProviderRow context={context} family={family} />
          {groups.map((group) => {
            const reset = context.canChange ? groupResetAction(translate, context, family, group) : undefined;
            return (
              <AdvancedGroup
                key={group.id}
                group={group}
                icon={ICONS[group.id]}
                summary={groupSummary(translate, group, family.advanced)}
                status={groupStatus(group, family.advanced)}
                open={openGroups.has(group.id)}
                onToggle={() => toggleGroup(group.id)}
                onReset={reset === undefined ? undefined : () => context.act(reset)}
              >
                {group.shown.map((name) => (
                  <Row key={name} name={name} context={context} family={family} stack={stack} send={send} />
                ))}
              </AdvancedGroup>
            );
          })}
        </div>
      )}
    </div>
  );
}
