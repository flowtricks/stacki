// "Load links ahead" (Astro's `prefetch`) as two rows: how much the site loads ahead (off, marked links, all links),
// and, only once it is on, when it starts (a follow-on row indented under it). One setting, so both rows propose the
// whole `prefetch` value together.
import { PREFETCH_STRATEGIES, type PrefetchStrategy, type SiteFieldView } from '../../../shared/properties/siteSettings/siteSettingsContract';
import { useTranslate } from '../../lib/i18n/useTranslate';
import Dropdown from '../../ui/Dropdown';
import { ResetIcon } from '../../ui/Icons';
import { SettingsRow, type SettingsRowProps } from '../../ui/settingsList/SettingsRow';
import { SettingsIconAction } from '../../ui/settingsList/SettingsRowParts';
import type { SiteControlProps } from './SiteControls';
import { isPrefetch, PREFETCH_MODES, prefetchOf, prefetchParts, type PrefetchMode } from './siteFieldValues';

const STRATEGY_DEFAULT = 'default';

export function PrefetchRows({
  view,
  editable,
  propose,
  ...row
}: SiteControlProps & Pick<SettingsRowProps, 'icon' | 'label' | 'help' | 'attributes'> & { readonly view: SiteFieldView }) {
  const translate = useTranslate();
  const parts = prefetchParts(view.state === 'value' && isPrefetch(view.value) ? view.value : undefined);
  const change = (mode: PrefetchMode, strategy: PrefetchStrategy | undefined): void => {
    propose([{ field: view.field, value: prefetchOf(mode, strategy) }]);
  };
  return (
    <>
      <SettingsRow
        {...row}
        control={
          <>
            {view.state === 'value' && editable && (
              <SettingsIconAction
                label={translate('site.reset')}
                icon={<ResetIcon size={12} />}
                presence="hover"
                onClick={() => propose([{ field: view.field, value: undefined }])}
              />
            )}
            <Dropdown<PrefetchMode>
              ariaLabel={translate('site.field.prefetch')}
              className="site-dropdown settings-dropdown"
              value={parts.mode}
              disabled={!editable}
              options={PREFETCH_MODES.map((mode) => ({
                value: mode,
                label: translate(`site.prefetch.${mode}`),
                description: translate(`site.prefetch.${mode}Help`),
              }))}
              optionLayout="stacked"
              menuWidthMin={240}
              onChange={(mode) => change(mode, parts.strategy)}
            />
          </>
        }
      />
      {parts.mode !== 'off' && (
        <SettingsRow
          label={translate('site.prefetch.strategy')}
          tone="follow"
          attributes={{ 'data-part': 'prefetchStrategy', 'data-state': parts.strategy === undefined ? 'unset' : 'value' }}
          control={
            <Dropdown<string>
              ariaLabel={translate('site.prefetch.strategy')}
              className="site-dropdown settings-dropdown"
              value={parts.strategy ?? STRATEGY_DEFAULT}
              disabled={!editable}
              options={[
                { value: STRATEGY_DEFAULT, label: translate('site.default', { value: translate('site.prefetch.hover') }), dim: true },
                ...PREFETCH_STRATEGIES.map((strategy) => ({ value: strategy, label: translate(`site.prefetch.${strategy}`) })),
              ]}
              onChange={(next) =>
                change(
                  parts.mode,
                  PREFETCH_STRATEGIES.find((strategy) => strategy === next),
                )
              }
            />
          }
        />
      )}
    </>
  );
}
