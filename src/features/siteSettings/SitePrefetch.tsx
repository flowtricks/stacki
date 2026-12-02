// "Load links ahead" (Astro's `prefetch`) as two plain rows: how much the site loads ahead (off, marked links, all
// links), and, only once it is on, when it starts. One setting, so both rows propose the whole `prefetch` value
// together. Both dropdowns show the value in effect ("On hover" when nothing is written), never a "Default:" prefix.
import { PREFETCH_STRATEGIES, type PrefetchStrategy } from '../../../shared/properties/siteSettings/siteSettingsContract';
import { useTranslate } from '../../lib/i18n/useTranslate';
import Dropdown from '../../ui/Dropdown';
import { SettingsRow } from '../../ui/settingsList/SettingsRow';
import type { SiteControlProps } from './SiteControls';
import { changedParts } from './siteChangedParts';
import { isPrefetch, PREFETCH_MODES, prefetchOf, prefetchParts, type PrefetchMode } from './siteFieldValues';

/** What Astro does when a mode is on and no strategy is written. */
const STRATEGY_FALLBACK: PrefetchStrategy = 'hover';

export function PrefetchRows(props: SiteControlProps & { readonly label: string; readonly help: string }) {
  const translate = useTranslate();
  const { view, editable, propose } = props;
  const parts = prefetchParts(view.state === 'value' && isPrefetch(view.value) ? view.value : undefined);
  const change = (mode: PrefetchMode, strategy: PrefetchStrategy | undefined): void => {
    propose([{ field: view.field, value: prefetchOf(mode, strategy) }]);
  };
  return (
    <>
      <SettingsRow
        label={props.label}
        help={props.help}
        attributes={{ 'data-field': view.field, 'data-state': view.state }}
        {...changedParts(translate, props)}
        control={
          <Dropdown<PrefetchMode>
            ariaLabel={translate('site.field.prefetch')}
            className="settings-dropdown"
            value={parts.mode}
            disabled={!editable}
            options={PREFETCH_MODES.map((mode) => ({
              value: mode,
              label: translate(`site.prefetch.${mode}`),
              description: translate(`site.prefetch.${mode}Help`),
            }))}
            optionLayout="stacked"
            onChange={(mode) => change(mode, parts.strategy)}
          />
        }
      />
      {parts.mode !== 'off' && (
        <SettingsRow
          label={translate('site.prefetch.strategy')}
          help={props.help}
          attributes={{ 'data-part': 'prefetchStrategy', 'data-state': parts.strategy === undefined ? 'unset' : 'value' }}
          control={
            <Dropdown<PrefetchStrategy>
              ariaLabel={translate('site.prefetch.strategy')}
              className="settings-dropdown"
              value={parts.strategy ?? STRATEGY_FALLBACK}
              disabled={!editable}
              options={PREFETCH_STRATEGIES.map((strategy) => ({ value: strategy, label: translate(`site.prefetch.${strategy}`) }))}
              onChange={(next) => change(parts.mode, next)}
            />
          }
        />
      )}
    </>
  );
}
