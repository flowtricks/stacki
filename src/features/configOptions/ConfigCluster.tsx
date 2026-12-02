// One row of a section's dialog (configSections.ts): a single option as its plain settings row, or options that
// belong together (image domains and address patterns; layout, fit and position) as ONE row that names them and
// previews what they say in words ("Default", "Image layout: Constrained · Responsive styles on"), opening into
// their own rows. Under "More options", an option Astro's default decides is a single muted line too (its label
// and the default in words) until opened, so a dialog shows few controls and every option is one press away.
import { useId, type ReactNode } from 'react';
import type { ConfigCluster as ConfigClusterSpec } from '../../../shared/properties/configOptions/configSections';
import { useTranslate } from '../../lib/i18n/useTranslate';
import type { Translator } from '../../lib/i18n/localeContext';
import { ChevronDownIcon, ChevronRightIcon } from '../../ui/Icons';
import { HighlightedLabel } from '../../ui/settingsList/settingsQuery';
import TipAnchor from '../../ui/TipAnchor';
import { isChanged, type ConfigRowModel } from './configModel';
import { ConfigRow, type ConfigRowProps } from './ConfigRow';
import { rowsSummary } from './configSummary';
import { fallbackText, optionHelp, optionLabel } from './configText';

export interface ConfigClusterProps {
  readonly cluster: ConfigClusterSpec;
  /** The cluster's options with their (drafted) views, in the cluster's order. */
  readonly rows: readonly ConfigRowModel[];
  /** Under "More options": an option at its default is a muted line until opened. */
  readonly quietDefaults: boolean;
  readonly open: boolean;
  readonly onToggle: () => void;
  /** The option "Find a setting" opened the dialog at, if any. */
  readonly found: string | undefined;
  readonly row: (row: ConfigRowModel) => Omit<ConfigRowProps, 'row' | 'found'>;
}

function Disclosure({
  id,
  label,
  help,
  preview,
  changed,
  open,
  onToggle,
  children,
}: {
  readonly id: string;
  readonly label: string;
  readonly help: string | undefined;
  readonly preview: string;
  readonly changed: boolean;
  readonly open: boolean;
  readonly onToggle: () => void;
  readonly children: ReactNode;
}) {
  const translate = useTranslate();
  const bodyId = useId();
  const head = (
    <button type="button" className="config-disclosure-head" aria-expanded={open} aria-controls={open ? bodyId : undefined} onClick={onToggle}>
      <span className="config-disclosure-label">
        <HighlightedLabel text={label} />
      </span>
      {changed && <span className="settings-changed-dot config-disclosure-dot" role="img" aria-label={translate('site.changedCue')} />}
      <span className="config-disclosure-preview">{preview}</span>
      <span className="config-disclosure-chevron" aria-hidden="true">
        {open ? <ChevronDownIcon size={12} /> : <ChevronRightIcon size={12} />}
      </span>
    </button>
  );
  return (
    <div className="config-disclosure" data-cluster={id} data-open={open ? 'true' : 'false'}>
      <div className="config-disclosure-line">
        <TipAnchor text={help}>{head}</TipAnchor>
      </div>
      {open && (
        <div className="config-disclosure-body" id={bodyId}>
          {children}
        </div>
      )}
    </div>
  );
}

function clusterLabel(translate: Translator, cluster: ConfigClusterSpec, rows: readonly ConfigRowModel[]): string {
  if (cluster.label !== undefined) {
    return translate(cluster.label);
  }
  const first = rows[0];
  return first === undefined ? cluster.id : optionLabel(translate, first.option);
}

export function ConfigCluster(props: ConfigClusterProps) {
  const translate = useTranslate();
  const { cluster, rows } = props;
  const drawn = rows.map((row) => <ConfigRow key={row.option.id} row={row} found={props.found === row.option.id} {...props.row(row)} />);
  const single = rows.length === 1 ? rows[0] : undefined;
  if (single !== undefined) {
    // A single option is its plain row, except a default one under "More options": one muted line until opened.
    const quiet = props.quietDefaults && !isChanged(single.view) && !props.open;
    if (!quiet) {
      return drawn;
    }
    return (
      <Disclosure
        id={cluster.id}
        label={optionLabel(translate, single.option)}
        help={optionHelp(translate, single.option)}
        preview={fallbackText(translate, single.option)}
        changed={false}
        open={false}
        onToggle={props.onToggle}
      >
        {drawn}
      </Disclosure>
    );
  }
  return (
    <Disclosure
      id={cluster.id}
      label={clusterLabel(translate, cluster, rows)}
      help={undefined}
      preview={rowsSummary(translate, rows)}
      changed={rows.some((row) => isChanged(row.view))}
      open={props.open}
      onToggle={props.onToggle}
    >
      {drawn}
    </Disclosure>
  );
}
