// An opened font card's details, continuing the card's one surface under its header (no card inside the card, no
// second fill, no borders): the four fields a designer needs first, the font's name and CSS variable, its weights
// and styles, and its provider, drawn as the Props panel draws fields (label above with its "?", full-width control),
// then where it is used (closed to a count), Advanced
// (closed), and the actions. Sections are set apart by space only. Which roles a font fills is not repeated here:
// the header's chips name them ("Code"), the CSS that points a role at the font is one of its uses, and roles are
// set in the Variables panel.
import { AdvancedSection } from '../advanced/AdvancedSection';
import { WeightsControl } from '../WeightsControl';
import { catalogOf, type CardContext, type Family } from './cardContext';
import { FontActions } from './FontActions';
import { NameSection } from './NameSection';
import { ProviderField } from './ProviderField';
import { UsageSection } from './UsageSection';

export function FontDetails({ context, family }: { readonly context: CardContext; readonly family: Family }) {
  return (
    <div className="fonts-details" data-details="">
      <NameSection context={context} family={family} />
      <WeightsControl state={context.state} family={family} catalog={catalogOf(context, family)} canChange={context.canChange} act={context.act} />
      <ProviderField context={context} family={family} />
      <UsageSection context={context} family={family} />
      <AdvancedSection context={context} family={family} />
      <FontActions context={context} family={family} />
    </div>
  );
}
