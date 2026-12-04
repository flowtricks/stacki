// A font from a package the project installs, for Astro's npm provider: the font packages package.json lists (read by
// the host, nothing fetched), then a family the package's stylesheet declares. A package not in the project yet is
// added through the Packages screen, the one place packages are installed.
import { useEffect, useState } from 'react';
import type { FontPackage, PackageFamily } from '../../../../shared/properties/fonts/fontProviderRequests';
import { useTranslate } from '../../../lib/i18n/useTranslate';
import type { FontsHost } from '../../../lib/fontsHost';
import Dropdown from '../../../ui/Dropdown';
import { reportErrorToast } from '../../../ui/errorNotices';
import InfoHint from '../../../ui/InfoHint';
import { Skeleton } from '../../../ui/Skeleton';
import { FONT_ERROR_KEYS } from '../fontsText';
import { PackageIcon } from './onlineIcons';

type Packages = { readonly kind: 'loading' } | { readonly kind: 'ready'; readonly packages: readonly FontPackage[] };

function usePackages(host: FontsHost): Packages {
  const translate = useTranslate();
  const [packages, setPackages] = useState<Packages>({ kind: 'loading' });
  useEffect(() => {
    let live = true;
    host.packageFonts().then(
      (result) => {
        if (!live) {
          return;
        }
        if (!result.ok) {
          reportErrorToast(translate(FONT_ERROR_KEYS[result.error.code]));
        }
        setPackages({ kind: 'ready', packages: result.ok ? result.value.packages : [] });
      },
      (failure: unknown) => {
        console.warn('The font packages could not be read.', failure);
        if (live) {
          reportErrorToast(translate('fonts.error.unreadable'));
          setPackages({ kind: 'ready', packages: [] });
        }
      },
    );
    return () => {
      live = false;
    };
  }, [host, translate]);
  return packages;
}

export function PackagePicker({
  host,
  packageName,
  family,
  onPackage,
  onFamily,
}: {
  readonly host: FontsHost;
  readonly packageName: string;
  readonly family: string;
  readonly onPackage: (name: string) => void;
  readonly onFamily: (family: PackageFamily | string) => void;
}) {
  const translate = useTranslate();
  const packages = usePackages(host);
  const openPackages = host.openPackages;
  if (packages.kind === 'loading') {
    return (
      <div className="fonts-field" aria-busy="true">
        <span className="fonts-label">{translate('fontProviders.package.package')}</span>
        <Skeleton width="100%" height="28px" />
      </div>
    );
  }
  const chosen = packages.packages.find((each) => each.name === packageName);
  const addRow =
    openPackages === undefined ? undefined : (
      <button type="button" className="seo-button fonts-search-on" onClick={openPackages}>
        {translate('fontProviders.package.add')}
      </button>
    );
  if (packages.packages.length === 0) {
    return (
      <div className="fonts-field">
        <span className="fonts-label">
          {translate('fontProviders.package.package')}
          <InfoHint text={translate('fontProviders.package.packageHelp')} />
        </span>
        <div className="seo-empty-line">{translate('fontProviders.package.none')}</div>
        {addRow}
      </div>
    );
  }
  const families = chosen?.families ?? [];
  return (
    <>
      <div className="fonts-field">
        <span className="fonts-label">
          {translate('fontProviders.package.package')}
          <InfoHint text={translate('fontProviders.package.packageHelp')} />
        </span>
        <Dropdown<string>
          ariaLabel={translate('fontProviders.package.package')}
          value={packageName}
          placeholder={translate('fontProviders.package.choose')}
          options={packages.packages.map((each) => ({
            value: each.name,
            label: each.name,
            icon: <PackageIcon />,
            ...(each.installed ? {} : { description: translate('fontProviders.package.notInstalled'), dim: true }),
          }))}
          optionLayout="stacked"
          onChange={onPackage}
        />
        {addRow}
      </div>
      {chosen !== undefined && (
        <div className="fonts-field">
          <span className="fonts-label">
            {translate('fontProviders.package.family')}
            <InfoHint text={translate('fontProviders.package.familyHelp')} />
          </span>
          {families.length > 0 ? (
            <Dropdown<string>
              ariaLabel={translate('fontProviders.package.family')}
              value={family}
              placeholder={translate('fontProviders.package.chooseFamily')}
              options={families.map((each) => ({ value: each.family, label: each.family }))}
              onChange={(name) => onFamily(families.find((each) => each.family === name) ?? name)}
            />
          ) : (
            <input
              type="text"
              value={family}
              maxLength={100}
              aria-label={translate('fontProviders.package.family')}
              placeholder={translate('fonts.online.familyPlaceholder')}
              onChange={(event) => onFamily(event.target.value)}
            />
          )}
        </div>
      )}
    </>
  );
}
