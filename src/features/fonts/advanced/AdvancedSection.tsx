// "Advanced", closed by default: the settings of Astro's font API beyond the name, weights, styles and provider the
// card shows first. Opened, they continue the card's one surface as Props-panel fields: the fallbacks first, as a
// field of their own (they are what readers see before the font arrives), then the other settings in a few flat
// plain-words groups (advancedGroups.ts), each a header line with its summary that opens in place. Only the
// settings the font's provider takes in the installed Astro are shown. Each edit is one key of the font's
// astro.config entry, and a group's undo is its written keys together; both are previewed as Review changes and
// written as one undo step. A value written as code stays "Set in code", and the `{}` view is the way to it.
import { useState } from 'react';
import type { AdvancedEdit, AdvancedKey } from '../../../../shared/properties/fonts/fontAdvanced';
import { useTranslate } from '../../../lib/i18n/useTranslate';
import { ChevronDownIcon, ChevronRightIcon } from '../../../ui/Icons';
import { catalogOf, type CardContext, type Family } from '../card/cardContext';
import { AdvancedGroup } from './AdvancedGroup';
import { GROUP_HEADINGS_MIN, groupResetAction, groupStatus, groupsFor, groupSummary, needsDisclosure, type GroupId } from './advancedGroups';
import { advancedAction } from './advancedModel';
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
      return <FallbacksRow setting={advanced.fallbacks} end={undefined} {...shared} />;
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
  const [openGroups, setOpenGroups] = useState<ReadonlySet<GroupId>>(new Set());
  const groups = groupsFor(family);
  // The section itself follows the disclosure rule: with only a few settings, they are shown in place.
  const fieldCount = groups.reduce((sum, group) => sum + group.shown.length, 0);
  const collapsible = needsDisclosure({ fieldCount, rareAndRisky: false });
  const shown = !collapsible || open;
  const others = groups.filter((group) => group.id !== 'fallbacks');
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
  const fallbacks = groups.find((group) => group.id === 'fallbacks');
  const fallbacksReset = fallbacks === undefined || !context.canChange ? undefined : groupResetAction(translate, context, family, fallbacks);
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
          {fallbacks !== undefined && (
            <FallbacksRow
              setting={family.advanced.fallbacks}
              editable={context.canChange}
              version={context.state.support.version}
              send={send}
              end={
                <ChangedMark
                  status={groupStatus(fallbacks, family.advanced)}
                  name={translate(fallbacks.title)}
                  onReset={fallbacksReset === undefined ? undefined : () => context.act(fallbacksReset)}
                />
              }
            />
          )}
          {others.map((group) => {
            const reset = context.canChange ? groupResetAction(translate, context, family, group) : undefined;
            return (
              <AdvancedGroup
                key={group.id}
                group={group}
                layout={
                  needsDisclosure({ fieldCount: group.shown.length, rareAndRisky: false })
                    ? 'disclosure'
                    : others.length >= GROUP_HEADINGS_MIN
                      ? 'heading'
                      : 'plain'
                }
                summary={groupSummary(translate, group, family.advanced)}
                status={groupStatus(group, family.advanced)}
                open={openGroups.has(group.id)}
                onToggle={() => toggleGroup(group.id)}
                onReset={reset === undefined ? undefined : () => context.act(reset)}
              >
                {group.shown.map((name) => (
                  <Row key={name} name={name} context={context} family={family} send={send} />
                ))}
              </AdvancedGroup>
            );
          })}
        </div>
      )}
    </div>
  );
}
