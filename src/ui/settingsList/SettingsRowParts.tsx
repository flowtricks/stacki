// The small pieces a settings row puts at its end or under its label, so every settings screen draws them alike: a
// quiet read-only value, a quiet chip (with its explanation as a tip, never an info mark), a small text action
// ("Open", "Manage in Packages") and a small icon action that appears with the row's hover or focus (a reset).
import type { ReactNode } from 'react';
import TipAnchor from '../TipAnchor';
import './settingsList.css';

/** A quiet inline value, such as the one line an empty list shows. */
export function SettingsValue({ children }: { readonly children: ReactNode }) {
  return <span className="settings-value">{children}</span>;
}

/**
 * A value shown but not changed here, in the control's place and size: plain text, or code (monospace) for what
 * astro.config writes. `lead` is a small mark before it (a host's logo); `end` is the one way on (`{}` to the file).
 */
export function SettingsReadOnly({
  children,
  tone,
  lead,
  end,
}: {
  readonly children: ReactNode;
  readonly tone?: 'text' | 'code' | 'quiet';
  readonly lead?: ReactNode;
  readonly end?: ReactNode;
}) {
  return (
    <span className="settings-read-only" data-tone={tone ?? 'text'}>
      {lead !== undefined && (
        <span className="settings-read-only-lead" aria-hidden="true">
          {lead}
        </span>
      )}
      <span className="settings-read-only-text">{children}</span>
      {end}
    </span>
  );
}

/** The small dot after a label that says the setting differs from its default; its words are its tip and its name. */
export function SettingsChangedDot({ label }: { readonly label: string }) {
  return (
    <TipAnchor text={label}>
      <span className="settings-changed-dot" role="img" aria-label={label} tabIndex={-1} />
    </TipAnchor>
  );
}

/** A quiet chip. With a tip it is a tab stop, so the explanation is reachable from the keyboard. */
export function SettingsChip({ children, tip, tone }: { readonly children: ReactNode; readonly tip?: string; readonly tone?: 'plain' | 'warn' }) {
  const chip = (
    <span className="settings-chip" data-tone={tone ?? 'plain'} tabIndex={tip === undefined ? undefined : 0}>
      {children}
    </span>
  );
  return tip === undefined ? chip : <TipAnchor text={tip}>{chip}</TipAnchor>;
}

/** A small text action at the row's end. */
export function SettingsAction({
  label,
  icon,
  attributes,
  onClick,
}: {
  readonly label: string;
  readonly icon?: ReactNode;
  readonly attributes?: Readonly<Record<`data-${string}`, string>>;
  readonly onClick: () => void;
}) {
  return (
    <button {...attributes} type="button" className="settings-row-action" onClick={onClick}>
      {icon}
      {label}
    </button>
  );
}

/**
 * A small icon action; its label is its tip and its name. `hover` keeps it quiet until the row is hovered or holds
 * focus (a reset beside a value); `always` shows it (the only way on from a row, such as "Open as code").
 */
export function SettingsIconAction({
  label,
  icon,
  presence,
  onClick,
}: {
  readonly label: string;
  readonly icon: ReactNode;
  readonly presence: 'hover' | 'always';
  readonly onClick: () => void;
}) {
  return (
    <TipAnchor text={label}>
      <button type="button" className="settings-icon-action" data-presence={presence} aria-label={label} onClick={onClick}>
        {icon}
      </button>
    </TipAnchor>
  );
}
