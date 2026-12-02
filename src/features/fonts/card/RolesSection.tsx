// What a font is used for: "Use for…" points a role variable (`--heading-family`) at it, through Review changes.
// Beside it, the font's own CSS variable as a quiet chip that copies itself, and the role variables that already
// point at it: the first few shown, the rest behind "+N more", so a long list never pushes the card down.
import { useState } from 'react';
import { copyText } from '../../../ui/copyText';
import { useTranslate } from '../../../lib/i18n/useTranslate';
import { CodeInline } from '../../../ui/CodeBlock';
import Dropdown from '../../../ui/Dropdown';
import TipAnchor from '../../../ui/TipAnchor';
import type { CardContext, Family } from './cardContext';

/** Role variables shown before "+N more". */
export const ROLES_SHOWN = 3;
const NO_ROLE = '';

function RolePicker({ context, family }: { readonly context: CardContext; readonly family: Family }) {
  const translate = useTranslate();
  const roles = context.state.roles.filter((role) => role.editable && role.target !== family.cssVariable);
  if (!context.canChange || roles.length === 0) {
    return undefined;
  }
  const options = [{ value: NO_ROLE, label: translate('fonts.card.useFor') }, ...roles.map((role) => ({ value: role.variable, label: role.variable }))];
  return (
    <Dropdown<string>
      ariaLabel={translate('fonts.card.useFor')}
      className="fonts-use-for"
      value={NO_ROLE}
      options={options}
      onChange={(role) => {
        if (role === NO_ROLE) {
          return;
        }
        context.act({
          kind: 'review',
          title: translate('fonts.change.connectTitle', { role, family: family.name }),
          deleteSwitch: false,
          state: context.state,
          changeOf: (current) => ({ kind: 'connect', revision: current.revision, role, cssVariable: family.cssVariable }),
        });
      }}
    />
  );
}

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
        <span className="fonts-detail-name">{translate('fonts.card.variable')}</span>
        <span className="fonts-detail-value">
          <VariableChip context={context} variable={family.cssVariable} />
        </span>
      </div>
      {family.roles.length > 0 && (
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
      )}
      <RolePicker context={context} family={family} />
    </div>
  );
}
