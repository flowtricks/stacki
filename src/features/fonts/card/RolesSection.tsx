// What a font is used for, read-only: the role variables that already point at it, each a quiet chip that copies
// itself, the first few shown and the rest behind "+N more", so a long list never pushes the card down. Roles are
// pointed at a font from the Variables panel, not from here; the font's own variable is edited in NameSection.
import { useState } from 'react';
import { copyText } from '../../../ui/copyText';
import { useTranslate } from '../../../lib/i18n/useTranslate';
import { CodeInline } from '../../../ui/CodeBlock';
import TipAnchor from '../../../ui/TipAnchor';
import type { CardContext, Family } from './cardContext';

/** Role variables shown before "+N more". */
export const ROLES_SHOWN = 3;

/** A CSS variable as a quiet chip; a click copies it and says so in a toast. */
export function VariableChip({ context, variable }: { readonly context: CardContext; readonly variable: string }) {
  const translate = useTranslate();
  return (
    <TipAnchor text={translate('fonts.card.copyVariable')}>
      <button
        type="button"
        className="fonts-variable-chip"
        data-variable={variable}
        onClick={() =>
          void copyText(variable).then((copied) => context.notify(translate(copied === 'copied' ? 'fonts.card.copied' : 'fonts.card.copyFailed', { variable })))
        }
      >
        <CodeInline text={variable} language="css" />
      </button>
    </TipAnchor>
  );
}

export function RolesSection({ context, family }: { readonly context: CardContext; readonly family: Family }) {
  const translate = useTranslate();
  const [all, setAll] = useState(false);
  const shown = all ? family.roles : family.roles.slice(0, ROLES_SHOWN);
  const hidden = family.roles.length - shown.length;
  return (
    <div className="fonts-detail-rows" data-section="roles">
      <div className="fonts-detail-row">
        <span className="fonts-detail-name">{translate('fonts.card.usedAs')}</span>
        <span className="fonts-detail-value fonts-chip-list" data-roles-list="">
          {shown.map((role) => (
            <VariableChip key={role} context={context} variable={role} />
          ))}
          {hidden > 0 && (
            <button type="button" className="fonts-more" data-more-roles="" onClick={() => setAll(true)}>
              {translate('fonts.card.plusMore', { count: hidden })}
            </button>
          )}
        </span>
      </div>
    </div>
  );
}
