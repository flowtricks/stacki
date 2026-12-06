// How loud a lint audit is, drawn the one way everywhere it shows: a tag with its icon and its word, red for Error
// (an exclamation in a circle), orange for Warning (the warning triangle), neutral for Off (the hidden eye). Both icons
// are from the Central set (src/ui/central/centralGeometry.tsx). Settings → Audits switches a rule's severity with
// `SeverityDropdown` (Error, Warning, Off); the recommended picker offers Error and Warning before a rule is added, and
// shows an already-set rule's severity as the read-only `SeverityTag`. Fills, never borders (lint.css `.lint-severity-tag`).
import type { LintSeverity } from '../../../../shared/properties/lintAudits/lintAuditsTypes';
import { useTranslate } from '../../../lib/i18n/useTranslate';
import Dropdown from '../../../ui/Dropdown';
import { ExclamationCircleIcon, HideIcon, WarningTriangleIcon } from '../../../ui/Icons';
import { SEVERITY_HINT_KEYS, SEVERITY_KEYS } from './lintText';
import './lint.css';

/** The severity's icon, in the tag's colour. */
export function SeverityIcon(props: { readonly severity: LintSeverity; readonly size?: number }) {
  const size = props.size ?? 12;
  switch (props.severity) {
    case 'error':
      return <ExclamationCircleIcon size={size} className="lint-severity-icon" />;
    case 'warning':
      return <WarningTriangleIcon size={size} className="lint-severity-icon" />;
    case 'off':
      return <HideIcon size={size} className="lint-severity-icon" />;
    default: {
      const exhaustive: never = props.severity;
      return exhaustive;
    }
  }
}

/** A severity as a read-only tag: its icon and its word, or `text` in its place ("Already set · Error", a count). */
export function SeverityTag(props: { readonly severity: LintSeverity; readonly text?: string }) {
  const translate = useTranslate();
  return (
    <span className={`lint-severity-tag ${props.severity}`} data-severity={props.severity}>
      <SeverityIcon severity={props.severity} />
      <span className="lint-severity-tag-label">{props.text ?? translate(SEVERITY_KEYS[props.severity])}</span>
    </span>
  );
}

/**
 * The severity switcher: the closed trigger is the tag (icon, word, chevron); the open menu lists each choice as the
 * same tag over what it does, with the check at the end of the chosen row. `choices` is the severities offered: all
 * three in Settings, Error and Warning in the picker (an unticked row there is "not added", so Off means nothing).
 */
export function SeverityDropdown<S extends LintSeverity>(props: {
  readonly value: S;
  readonly choices: readonly S[];
  readonly ariaLabel: string;
  readonly disabled?: boolean;
  readonly onChange: (severity: S) => void;
}) {
  const translate = useTranslate();
  return (
    <Dropdown<S>
      ariaLabel={props.ariaLabel}
      className={`lint-severity ${props.value}`}
      menuClassName="lint-severity-menu"
      value={props.value}
      optionLayout="stacked"
      menuWidthMin={240}
      menuAlign="end"
      {...(props.disabled === true ? { disabled: true } : {})}
      options={props.choices.map((severity) => ({
        value: severity,
        label: translate(SEVERITY_KEYS[severity]),
        icon: <SeverityIcon severity={severity} />,
        rowView: <SeverityTag severity={severity} />,
        description: translate(SEVERITY_HINT_KEYS[severity]),
      }))}
      onChange={(severity) => {
        if (severity !== props.value) {
          props.onChange(severity);
        }
      }}
    />
  );
}
