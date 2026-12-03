// A font's two names, edited in place on its card: the font's name (its family) and its main CSS variable
// (`--font-fraunces`). Each is a field as the Props panel draws one (styles.css `.props-field`): its label with the
// kind icon above (words, code), a full-width filled input below, and the app's one input focus (controls.css).
// The markup is the Props panel's, built from the shared pieces in src/ui (features do not import each other). The
// variable is code, so at rest it is drawn highlighted (CodeInline) over its own transparent text; focused, the
// plain text edits. Enter or leaving the field
// checks the new name (fontRename.ts): a refused name says why in a toast and the field goes back to what it was;
// an accepted one opens Review changes, which lists every file the change touches and writes it as one undo step.
// Escape puts the old name back. An online font keeps its provider's name, so its name field is read-only with a
// tip; its variable can still be renamed.
import { useEffect, useId, useRef, useState } from 'react';
import { assert } from '../../../../shared/core/assert';
import type { Result } from '../../../../shared/core/result';
import { FONT_LIMITS } from '../../../../shared/properties/fonts/fontLimits';
import { checkFamilyRename, checkVariableRename, type RenameRefusal } from '../../../../shared/properties/fonts/fontRename';
import { useTranslate } from '../../../lib/i18n/useTranslate';
import { CHIP_KIND_ICONS } from '../../../ui/chipKind/chipIcons';
import { CodeInline } from '../../../ui/CodeBlock';
import TipAnchor from '../../../ui/TipAnchor';
import type { CardContext, Family } from './cardContext';
import { FieldHelp } from './FieldHelp';

type Translate = ReturnType<typeof useTranslate>;

/** The variables a font's new one must not be, as far as the screen knows; the host checks the site's CSS too. */
export function variablesTaken(context: Pick<CardContext, 'state'>, family: Family): ReadonlySet<string> {
  const taken = new Set<string>();
  for (const each of context.state.families) {
    if (each.kind === 'family' && each.cssVariable !== family.cssVariable) {
      taken.add(each.cssVariable);
    }
  }
  for (const role of context.state.roles) {
    taken.add(role.variable);
  }
  assert(!taken.has(family.cssVariable), 'A font may keep its own variable');
  return taken;
}

function refusalText(translate: Translate, refusal: Exclude<RenameRefusal, 'unchanged'>, field: 'name' | 'variable', typed: string): string {
  switch (refusal) {
    case 'empty':
      return translate(field === 'name' ? 'fonts.rename.nameEmpty' : 'fonts.rename.variableEmpty');
    case 'too-long':
      return translate('fonts.rename.tooLong', { count: FONT_LIMITS.nameCharsMax });
    case 'shape':
      return translate(field === 'name' ? 'fonts.rename.nameShape' : 'fonts.rename.variableShape');
    case 'taken':
      return translate(field === 'name' ? 'fonts.rename.nameTaken' : 'fonts.rename.variableTaken', { name: typed.trim() });
    default: {
      const exhaustive: never = refusal;
      return exhaustive;
    }
  }
}

interface FieldProps {
  readonly field: 'name' | 'variable';
  readonly value: string;
  readonly label: string;
  /** Why the field is read-only; undefined when it can be edited. */
  readonly locked: string | undefined;
  readonly check: (typed: string) => Result<string, RenameRefusal>;
  readonly notify: (message: string) => void;
  readonly onRename: (next: string) => void;
}

/** One name in a Props-panel field: its label above, checked on Enter or blur. */
export function InlineNameField({
  field,
  value,
  label,
  caption,
  help,
  locked,
  check,
  notify,
  onRename,
}: FieldProps & { readonly caption: string; readonly help: string }) {
  const translate = useTranslate();
  const [draft, setDraft] = useState(value);
  // Escape blurs the field too; this keeps that blur from checking the draft it just threw away.
  const cancelled = useRef(false);
  const id = useId();
  useEffect(() => setDraft(value), [value]);
  const submit = (): void => {
    const checked = check(draft);
    if (checked.ok) {
      onRename(checked.value);
      setDraft(value);
      return;
    }
    if (checked.error !== 'unchanged') {
      notify(refusalText(translate, checked.error, field, draft));
    }
    setDraft(value);
  };
  const KindIcon = field === 'variable' ? CHIP_KIND_ICONS.expression : CHIP_KIND_ICONS.text;
  const input = (
    <input
      id={id}
      type="text"
      className={field === 'variable' ? 'fonts-name-input is-code' : 'fonts-name-input'}
      aria-label={label}
      value={draft}
      readOnly={locked !== undefined}
      maxLength={FONT_LIMITS.nameCharsMax + 2}
      spellCheck={false}
      autoComplete="off"
      data-name-field={field}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={() => {
        const skip = cancelled.current;
        cancelled.current = false;
        if (skip) {
          setDraft(value);
        } else if (locked === undefined && draft !== value) {
          submit();
        }
      }}
      onKeyDown={(event) => {
        // Enter and Escape both leave the field; the blur that follows checks the draft, unless it was Escape.
        if (event.key === 'Enter') {
          event.preventDefault();
          event.currentTarget.blur();
        } else if (event.key === 'Escape') {
          event.preventDefault();
          cancelled.current = true;
          event.currentTarget.blur();
        }
      }}
    />
  );
  return (
    <div className="props-field fonts-name-prop" data-name-row={field}>
      <label htmlFor={id}>
        <span className="prop-label">
          <KindIcon size={12} className={field === 'variable' ? 'prop-label-icon is-code' : 'prop-label-icon is-string'} />
          {caption}
        </span>
        <FieldHelp text={help} />
      </label>
      <TipAnchor text={locked} className="fonts-name-anchor">
        {field === 'variable' ? (
          <span className="fonts-code-input">
            {input}
            <CodeInline text={draft} language="css" className="fonts-code-input-mirror" />
          </span>
        ) : (
          input
        )}
      </TipAnchor>
    </div>
  );
}

export function NameSection({ context, family }: { readonly context: CardContext; readonly family: Family }) {
  const translate = useTranslate();
  const others = context.state.families.flatMap((each) => (each.kind === 'family' && each.cssVariable !== family.cssVariable ? [each.name] : []));
  const nameLocked = !context.canChange ? translate('fonts.rename.readOnly') : family.provider === 'local' ? undefined : translate('fonts.rename.nameOnline');
  return (
    <div className="fonts-name-fields" data-section="names">
      <InlineNameField
        field="name"
        value={family.name}
        caption={translate('fonts.card.name')}
        help={translate('fonts.help.name')}
        label={translate('fonts.setup.family')}
        locked={nameLocked}
        check={(typed) => checkFamilyRename(typed, family.name, others)}
        notify={context.notify}
        onRename={(name) =>
          context.act({
            kind: 'review',
            title: translate('fonts.change.renameTitle', { family: family.name, name }),
            deleteSwitch: false,
            state: context.state,
            changeOf: (current) => ({ kind: 'rename', revision: current.revision, cssVariable: family.cssVariable, family: name }),
          })
        }
      />
      <InlineNameField
        field="variable"
        value={family.cssVariable}
        caption={translate('fonts.card.variable')}
        help={translate('fonts.help.variable')}
        label={translate('fonts.rename.variableLabel')}
        locked={context.canChange ? undefined : translate('fonts.rename.readOnly')}
        check={(typed) => checkVariableRename(typed, family.cssVariable, variablesTaken(context, family))}
        notify={context.notify}
        onRename={(to) =>
          context.act({
            kind: 'review',
            title: translate('fonts.change.variableTitle', { from: family.cssVariable, to }),
            deleteSwitch: false,
            state: context.state,
            changeOf: (current) => ({ kind: 'variable', revision: current.revision, cssVariable: family.cssVariable, to }),
          })
        }
      />
    </div>
  );
}
