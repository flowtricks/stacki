// An opened font card, in flat sections set apart by space and one fill level (no card inside the card, no
// borders): the sample line, its name and CSS variable (edited in place), weights and italic, what it is used for, where it is used (closed to a count),
// Advanced (closed), and the actions. Each section is its own small component.
import type { ReactNode } from 'react';
import { useTranslate } from '../../../lib/i18n/useTranslate';
import { AdvancedSection } from '../advanced/AdvancedSection';
import { WeightsControl } from '../WeightsControl';
import { catalogOf, type CardContext, type Family } from './cardContext';
import { FontActions } from './FontActions';
import { NameSection } from './NameSection';
import { PreviewSection } from './PreviewSection';
import { RolesSection } from './RolesSection';
import { UsageSection } from './UsageSection';

function Section({ title, name, children }: { readonly title: string; readonly name: string; readonly children: ReactNode }) {
  return (
    <section className="fonts-detail-section" aria-label={title} data-detail-section={name}>
      <h5 className="fonts-detail-title">{title}</h5>
      {children}
    </section>
  );
}

export function FontDetails({ context, family, stack }: { readonly context: CardContext; readonly family: Family; readonly stack: string }) {
  const translate = useTranslate();
  return (
    <div className="fonts-details" data-details="">
      <PreviewSection context={context} stack={stack} />
      <Section title={translate('fonts.card.namesTitle')} name="names">
        <NameSection context={context} family={family} />
      </Section>
      <Section title={translate('fonts.weights.label')} name="weights">
        <WeightsControl
          state={context.state}
          family={family}
          fontFamily={stack}
          catalog={catalogOf(context, family)}
          canChange={context.canChange}
          act={context.act}
        />
      </Section>
      {family.roles.length > 0 && (
        <Section title={translate('fonts.card.rolesTitle')} name="roles">
          <RolesSection context={context} family={family} />
        </Section>
      )}
      <UsageSection context={context} family={family} />
      <AdvancedSection context={context} family={family} stack={stack} />
      <FontActions context={context} family={family} />
    </div>
  );
}
