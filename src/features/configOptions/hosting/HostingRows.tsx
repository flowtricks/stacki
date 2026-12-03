// The Hosting rows of Settings > Config ("Build and output"): the hosting mode and the server adapter as custom
// dropdowns, each change reviewed before it is written on its own (HostingReview.tsx), never drafted with the
// section's other edits, because it may install or remove a package. The mode reads in Page settings' words ("Build once (SSG)",
// "Build on each visit (SSR)"), with the same tips; choosing "each visit" in a site with no adapter opens the same
// "Add a server adapter" dialog the Pages panel does. The adapter lists the adapters Stacki installs with their
// brand marks (the one logo tile, src/ui/brandLogos), the one for the host the site publishes to first and marked,
// and None. A row that cannot be changed here is disabled with the reason as its tip, never silently read-only; one
// whose value is written by code is the screen's usual "Set in code" value with `{}` to the file.
import { useEffect, useState, type ReactNode } from 'react';
import { ADAPTER_PACKAGES, RENDERING_ADAPTERS, type RenderingAdapter, type RenderingMode } from '../../../../shared/properties/pageRendering';
import type { ReadOnlySetting } from '../../../../shared/properties/siteSettings/siteSettingsContract';
import { adapterOfPackage } from '../../../../shared/properties/siteHosting';
import { useTranslate, useTranslateDescribed } from '../../../lib/i18n/useTranslate';
import type { Translator } from '../../../lib/i18n/localeContext';
import type { SiteHostingHost } from '../../../lib/siteHostingHost';
import { BrandLogo } from '../../../ui/brandLogos/BrandLogo';
import type { BrandSlug } from '../../../ui/brandLogos/brandLogoTable';
import { centralIcon } from '../../../ui/central/CentralIcon';
import { plug } from '../../../ui/central/centralGeometry';
import Dropdown, { type DropdownOption } from '../../../ui/Dropdown';
import { renderingModeIcon } from '../../../ui/renderingModeIcon';
import { SettingsRow, type SettingsRowProps } from '../../../ui/settingsList/SettingsRow';
import { SettingsReadOnly } from '../../../ui/settingsList/SettingsRowParts';
import TipAnchor from '../../../ui/TipAnchor';
import { CodeStateValue } from './CodeStateValue';
import { HostingReviewDialog } from './HostingReview';
import { useHostingChange } from './useHostingChange';
import './hosting.css';

const PlugIcon = centralIcon(plug, 12);

/** Each adapter's mark from the brand logo set (resources/brandLogos). */
const ADAPTER_SLUGS: Readonly<Record<RenderingAdapter, BrandSlug>> = {
  node: 'nodedotjs',
  vercel: 'vercel',
  netlify: 'netlify',
  cloudflare: 'cloudflare',
};

type AdapterChoice = RenderingAdapter | 'none';

/** A row's label, tip and attributes, as the Config row that draws it makes them. */
type RowBase = Pick<SettingsRowProps, 'label' | 'help' | 'cues' | 'attributes'>;

/** What astro.config says about hosting: the mode (`output`) and the adapter's package. */
export interface HostingSettings {
  readonly output: ReadOnlySetting;
  readonly adapter: ReadOnlySetting;
}

export interface HostingRowsProps {
  readonly state: HostingSettings;
  readonly hosting: SiteHostingHost | undefined;
  /** Why the screen writes nothing (an untested Astro, a look-only role); undefined when it may. */
  readonly lock: string | undefined;
  readonly openCode: (() => void) | undefined;
  readonly output: RowBase | undefined;
  readonly adapter: RowBase | undefined;
}

/** The mode the site builds pages in, from `output`; undefined when code decides it. */
export function modeOf(output: ReadOnlySetting): RenderingMode | undefined {
  switch (output.kind) {
    case 'unset':
      return 'static';
    case 'code':
      return undefined;
    case 'value':
      // Astro 4's `hybrid` builds pages once unless they say otherwise, as `static` does.
      if (output.value === 'server') {
        return 'server';
      }
      return output.value === 'static' || output.value === 'hybrid' ? 'static' : undefined;
    default: {
      const exhaustive: never = output;
      return exhaustive;
    }
  }
}

/** The adapter as the dropdown lists it; `other` for one Stacki does not install, `code` when code decides it. */
export function adapterChoiceOf(adapter: ReadOnlySetting): AdapterChoice | 'other' | 'code' {
  switch (adapter.kind) {
    case 'unset':
      return 'none';
    case 'code':
      return 'code';
    case 'value':
      return adapterOfPackage(adapter.value) ?? 'other';
    default: {
      const exhaustive: never = adapter;
      return exhaustive;
    }
  }
}

export function HostingRows(props: HostingRowsProps) {
  const translate = useTranslate();
  const translateDescribed = useTranslateDescribed();
  const { state, hosting, lock, openCode } = props;
  const changes = useHostingChange(hosting);
  const hostAdapter = useHostAdapter(hosting);
  const unavailable =
    hosting === undefined ? translate('siteHosting.unavailable') : hosting.unavailable === undefined ? undefined : translateDescribed(hosting.unavailable);
  const reason = lock ?? unavailable;
  const mode = modeOf(state.output);
  const adapter = adapterChoiceOf(state.adapter);
  const busy = changes.review.kind !== 'none';
  return (
    <>
      {props.output !== undefined && (
        <SettingsRow
          {...props.output}
          control={
            mode === undefined ? (
              <CodeStateValue path={['output']} written={undefined} openCode={openCode} />
            ) : (
              <Locked reason={reason}>
                <Dropdown<RenderingMode>
                  className="settings-dropdown site-hosting-mode"
                  ariaLabel={props.output.label}
                  value={mode}
                  options={modeOptions(translate, adapter)}
                  optionLayout="stacked"
                  disabled={reason !== undefined || busy}
                  onChange={(next) => {
                    if (next === mode) {
                      return;
                    }
                    if (next === 'server' && adapter === 'none') {
                      changes.openAdapterDialog();
                      return;
                    }
                    changes.propose({ kind: 'mode', mode: next });
                  }}
                />
              </Locked>
            )
          }
        />
      )}
      {props.adapter !== undefined && (
        <SettingsRow
          {...props.adapter}
          control={
            adapter === 'code' ? (
              <CodeStateValue path={['adapter']} written={undefined} openCode={openCode} />
            ) : adapter === 'other' ? (
              <OtherAdapter state={state} />
            ) : (
              <Locked reason={reason}>
                <Dropdown<AdapterChoice>
                  className="settings-dropdown site-hosting-adapter"
                  ariaLabel={props.adapter.label}
                  value={adapter}
                  options={adapterOptions(translate, hostAdapter)}
                  disabled={reason !== undefined || busy}
                  onChange={(next) => {
                    if (next === adapter) {
                      return;
                    }
                    changes.propose(next === 'none' ? { kind: 'no-adapter' } : { kind: 'adapter', adapter: next, then: 'keep-mode' });
                  }}
                />
              </Locked>
            )
          }
        />
      )}
      {changes.review.kind === 'adapter-dialog' && hosting?.addServerAdapter(changes.cancel)}
      <HostingReviewDialog review={changes.review} onRemovePackage={changes.toggleRemovePackage} onCancel={changes.cancel} onSave={changes.save} />
    </>
  );
}

// A disabled control keeps its reason as a tip: the wrapper takes the pointer the control swallows.
function Locked({ reason, children }: { readonly reason: string | undefined; readonly children: ReactNode }) {
  return (
    <TipAnchor text={reason} className="site-hosting-control">
      {children}
    </TipAnchor>
  );
}

// An adapter Stacki does not install (a community one, or a function of the project's own): shown as written.
function OtherAdapter({ state }: { readonly state: HostingSettings }) {
  const translate = useTranslate();
  const name = state.adapter.kind === 'value' ? state.adapter.value : '';
  return (
    <TipAnchor text={translate('siteHosting.adapterOther')} className="site-hosting-control">
      <SettingsReadOnly tone="code" lead={<PlugIcon size={12} />}>
        {name}
      </SettingsReadOnly>
    </TipAnchor>
  );
}

// The host's adapter, read once per host: the dropdown is drawn at once, and the mark joins it when known.
function useHostAdapter(hosting: SiteHostingHost | undefined): RenderingAdapter | undefined {
  const [hostAdapter, setHostAdapter] = useState<RenderingAdapter | undefined>(undefined);
  useEffect(() => {
    if (hosting === undefined) {
      return undefined;
    }
    let live = true;
    void hosting.facts().then((facts) => {
      if (live && facts.ok) {
        setHostAdapter(facts.value.hostAdapter);
      }
    });
    return () => {
      live = false;
    };
  }, [hosting]);
  return hostAdapter;
}

function modeOptions(translate: Translator, adapter: AdapterChoice | 'other' | 'code'): readonly DropdownOption<RenderingMode>[] {
  const server: DropdownOption<RenderingMode> = {
    value: 'server',
    label: translate('pages.rendering.server'),
    title: translate('pages.rendering.server.tip'),
    icon: renderingModeIcon('server', 13),
  };
  return [
    { value: 'static', label: translate('pages.rendering.static'), title: translate('pages.rendering.static.tip'), icon: renderingModeIcon('static', 13) },
    // With an adapter set by code Stacki cannot tell whether one is there: "each visit" is listed, with the reason.
    adapter === 'code' ? { ...server, disabled: true, description: translate('pages.rendering.adapterCode') } : server,
  ];
}

function adapterOptions(translate: Translator, hostAdapter: RenderingAdapter | undefined): readonly DropdownOption<AdapterChoice>[] {
  // The host's adapter leads, so the likely choice is the first one.
  const ordered = hostAdapter === undefined ? RENDERING_ADAPTERS : [hostAdapter, ...RENDERING_ADAPTERS.filter((each) => each !== hostAdapter)];
  return [
    { value: 'none', label: translate('site.facts.noAdapter'), icon: <BrandLogo look={{ kind: 'icon', icon: <PlugIcon size={12} />, name: 'none' }} /> },
    ...ordered.map((adapter): DropdownOption<AdapterChoice> => ({
      value: adapter,
      label: ADAPTER_PACKAGES[adapter].label,
      ...(adapter === hostAdapter ? { hint: translate('siteHosting.adapter.fromHost') } : {}),
      title: ADAPTER_PACKAGES[adapter].packageName,
      icon: <BrandLogo look={{ kind: 'mark', slug: ADAPTER_SLUGS[adapter] }} />,
    })),
  ];
}
