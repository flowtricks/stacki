// The online half of "Add a font": choose a provider (each with its logo), find a family the way that provider offers
// them (a searched list for Google Fonts, Fontsource, Bunny Fonts and Fontshare; the families of an Adobe Fonts web
// project by its ID; a font package the project installs; Google's icon families), see it drawn in itself where the
// provider serves a sample (one face fetched by the app, checked, and drawn from memory), then choose its weights,
// italic and character sets from what the family has. A list is downloaded only after the person agrees once to
// contact that provider; until then, or offline, the name can be typed by hand. The site itself downloads the font
// when it is built.
import { useEffect, useMemo, useRef, useState } from 'react';
import { previewFaceOf, type CatalogFamily } from '../../../shared/properties/fonts/fontCatalog';
import { googleIconsCatalog } from '../../../shared/properties/fonts/fontProviderCatalogs';
import { FONT_PROVIDER_SPECS, ONLINE_PROVIDER_ORDER } from '../../../shared/properties/fonts/fontProviderRegistry';
import type { CatalogRequest, PackageFamily } from '../../../shared/properties/fonts/fontProviderRequests';
import { slugOf } from '../../../shared/properties/fonts/fontNames';
import type { FontStyle, OnlineProvider } from '../../../shared/properties/fonts/fontsContract';
import { useTranslate } from '../../lib/i18n/useTranslate';
import type { FontsHost } from '../../lib/fontsHost';
import Dropdown from '../../ui/Dropdown';
import InfoHint from '../../ui/InfoHint';
import SegSwitch from '../../ui/SegSwitch';
import type { AddDraft } from './addFontModel';
import { previewFamily, previewStack } from './fontFaces';
import { PROVIDER_KEYS, serviceNameKey } from './fontsText';
import { NAMED_WEIGHTS, weightWord } from './fontWords';
import { AdobeProjectField, normalizedProject } from './online/AdobeProjectField';
import { CatalogPicker, FixedPicker } from './online/CatalogPicker';
import { PackagePicker } from './online/PackagePicker';
import { FontProviderLogo } from './fontProviderLogos';
import { useCatalog } from './useCatalog';

type Update = (change: (current: AddDraft) => AddDraft) => void;

/** Faces a sample downloads at once: the chosen weights, upright and italic. */
const PREVIEW_FACES_MAX = 9;

function toggled<T>(values: readonly T[], value: T): readonly T[] {
  return values.includes(value) ? values.filter((each) => each !== value) : [...values, value];
}

/** The picked family drawn in itself: the chosen weights' sample faces, loaded through the host. */
function usePickedPreview(
  host: FontsHost,
  picked: CatalogFamily | undefined,
  choice: { readonly weights: readonly number[]; readonly italic: boolean },
): string | undefined {
  const { weights, italic } = choice;
  const [family, setFamily] = useState<string | undefined>(undefined);
  const wanted =
    picked === undefined
      ? []
      : (weights.length === 0 ? [picked.weights[0] ?? 400] : weights).filter((weight) => picked.weights.includes(weight)).slice(0, PREVIEW_FACES_MAX);
  const key = picked === undefined ? '' : `${picked.preview.kind}:${picked.id}:${wanted.join(',')}:${String(italic)}`;
  const ticket = useRef(0);
  // What to ask for is read when `key` changes; `key` names the pick, the weights and italic together.
  const asked = useRef({ picked, wanted, italic });
  asked.current = { picked, wanted, italic };
  useEffect(() => {
    const now = asked.current;
    const chosen = now.picked;
    ticket.current += 1;
    const mine = ticket.current;
    if (chosen === undefined) {
      setFamily(undefined);
      return;
    }
    const styles: readonly FontStyle[] = now.italic && chosen.styles.includes('italic') ? ['normal', 'italic'] : ['normal'];
    const asks = styles.flatMap((style) =>
      now.wanted.flatMap((weight) => {
        const face = previewFaceOf(chosen, weight, style);
        return face === undefined ? [] : [{ weight, style, face }];
      }),
    );
    if (asks.length === 0) {
      setFamily(undefined);
      return;
    }
    void Promise.all(asks.map((ask) => host.onlinePreview(ask.face))).then(async (results) => {
      const faces = results.flatMap((result, index) => {
        const ask = asks[index];
        return result.ok && ask !== undefined ? [{ weight: String(ask.weight), style: ask.style, bytes: result.value.bytes }] : [];
      });
      // A newer pick or choice supersedes this one: its answer is dropped.
      if (mine !== ticket.current) {
        return;
      }
      setFamily(faces.length === 0 ? undefined : await previewFamily(`online:${key}`, faces));
    });
  }, [host, key]);
  return family;
}

/** The list a provider browses, or undefined when it has none to download (or no Adobe project is asked for yet). */
function catalogRequestOf(provider: OnlineProvider, project: string | undefined): CatalogRequest | undefined {
  const catalog = FONT_PROVIDER_SPECS[provider].catalog;
  switch (catalog) {
    case 'fontsource':
    case 'bunny':
    case 'fontshare':
      return { catalog };
    case 'adobe-kit':
      return project === undefined ? undefined : { catalog, project };
    case 'packages':
    case 'icons':
    case 'files':
      return undefined;
    default: {
      const exhaustive: never = catalog;
      return exhaustive;
    }
  }
}

/** A package's family as a catalog family, so its weights and styles offer themselves like any other pick. */
function packageFamily(family: PackageFamily): CatalogFamily {
  return {
    id: slugOf(family.family) ?? 'font',
    family: family.family,
    subsets: ['latin'],
    weights: family.weights.length === 0 ? [400] : family.weights,
    styles: family.styles.length === 0 ? ['normal'] : family.styles,
    defaultSubset: 'latin',
    variable: false,
    category: 'other',
    google: false,
    preview: { kind: 'none' },
    license: undefined,
  };
}

/** The draft after picking a family: its name, and the weights and sets it has that most sites want. */
function withPick(current: AddDraft, family: CatalogFamily): AddDraft {
  const common = [400, 700].filter((weight) => family.weights.includes(weight));
  return {
    ...current,
    picked: family,
    family: family.family,
    weights: common.length > 0 ? common : family.weights.slice(0, 1),
    italic: false,
    subsets: [family.defaultSubset],
  };
}

export function OnlineFields({ host, draft, update }: { readonly host: FontsHost; readonly draft: AddDraft; readonly update: Update }) {
  const translate = useTranslate();
  const spec = FONT_PROVIDER_SPECS[draft.provider];
  // The Adobe project whose families are listed: set when the person asks, not as they type.
  const [shownProject, setShownProject] = useState<string | undefined>(undefined);
  const request = catalogRequestOf(draft.provider, shownProject);
  const catalog = useCatalog(host, request);
  const icons = useMemo(() => googleIconsCatalog(), []);
  const picked = draft.picked;
  const previewName = usePickedPreview(host, picked, { weights: draft.weights, italic: draft.italic });
  const stack = previewStack(previewName, 'sans-serif');
  const providerName = translate(request === undefined ? PROVIDER_KEYS[draft.provider] : serviceNameKey(request.catalog));
  const providers = ONLINE_PROVIDER_ORDER.map((value) => ({
    value,
    label: translate(PROVIDER_KEYS[value]),
    icon: <FontProviderLogo provider={value} name={translate(PROVIDER_KEYS[value])} />,
  }));
  const pick = (family: CatalogFamily): void => update((current) => withPick(current, family));
  const type = (family: string): void => update((current) => ({ ...current, family, picked: undefined }));
  const weights = picked === undefined ? NAMED_WEIGHTS : NAMED_WEIGHTS.filter((weight) => picked.weights.includes(weight));
  const subsets = picked === undefined ? ['latin', 'latin-ext'] : picked.subsets;
  const loadProject = (): void => {
    const project = normalizedProject(draft.project);
    update((current) => ({ ...current, project, picked: undefined }));
    if (project === shownProject) {
      // The same project again (after a failure, or a declined question): ask and download once more.
      void catalog.turnOn();
    } else {
      setShownProject(project);
    }
  };
  return (
    <div className="fonts-fields">
      <div className="fonts-field">
        <span className="fonts-label">
          {translate('fonts.online.provider')}
          <InfoHint text={translate('fonts.online.privacy')} />
        </span>
        <Dropdown<OnlineProvider>
          ariaLabel={translate('fonts.online.provider')}
          className="fonts-provider-dropdown"
          menuClassName="fonts-provider-menu"
          value={draft.provider}
          options={providers}
          onChange={(provider) => {
            setShownProject(undefined);
            // A family picked from the last provider's list is that provider's; a typed name carries over.
            update((current) => ({ ...current, provider, picked: undefined, family: current.picked === undefined ? current.family : '' }));
          }}
        />
      </div>
      {draft.provider === 'adobe' && (
        <AdobeProjectField project={draft.project} onChange={(project) => update((current) => ({ ...current, project }))} onLoad={loadProject} />
      )}
      {spec.catalog === 'packages' && (
        <PackagePicker
          host={host}
          packageName={draft.packageName}
          family={draft.family}
          onPackage={(packageName) => update((current) => ({ ...current, packageName, family: '', picked: undefined }))}
          onFamily={(family) => (typeof family === 'string' ? type(family) : pick(packageFamily(family)))}
        />
      )}
      {spec.catalog === 'icons' && <FixedPicker families={icons} picked={picked} onPick={pick} />}
      {(spec.catalog === 'fontsource' ||
        spec.catalog === 'bunny' ||
        spec.catalog === 'fontshare' ||
        (spec.catalog === 'adobe-kit' && shownProject !== undefined)) && (
        <CatalogPicker
          key={request === undefined ? draft.provider : `${draft.provider}:${request.catalog === 'adobe-kit' ? request.project : ''}`}
          catalog={catalog}
          only={draft.provider === 'google' ? 'google' : 'all'}
          browse={draft.provider === 'adobe' ? 'whole' : 'search'}
          provider={providerName}
          family={draft.family}
          picked={picked}
          onType={type}
          onPick={pick}
        />
      )}
      {picked !== undefined && picked.preview.kind !== 'none' && (
        <div className="fonts-online-preview" data-online-preview={previewName === undefined ? 'loading' : 'ready'}>
          <span className="fonts-online-name" style={{ fontFamily: stack }}>
            {picked.family}
          </span>
        </div>
      )}
      <div className="fonts-field">
        <span className="fonts-label">
          {translate('fonts.online.weights')}
          <InfoHint text={translate('fonts.online.weightsHelp')} />
        </span>
        <div className="fonts-weights" role="group" aria-label={translate('fonts.online.weights')}>
          {weights.map((weight) => {
            const on = draft.weights.includes(weight);
            return (
              <button
                key={weight}
                type="button"
                className={on ? 'fonts-weight on' : 'fonts-weight'}
                aria-pressed={on}
                style={{ fontFamily: stack, fontWeight: weight }}
                onClick={() => update((current) => ({ ...current, weights: toggled(current.weights, weight) }))}
              >
                {weightWord(translate, weight)}
              </button>
            );
          })}
        </div>
      </div>
      {spec.italic && (picked === undefined || picked.styles.includes('italic')) && (
        <div className="fonts-field">
          <span className="fonts-label">{translate('fonts.online.italic')}</span>
          <SegSwitch
            options={[
              { value: true, label: translate('config.choice.on') },
              { value: false, label: translate('config.choice.off') },
            ]}
            current={draft.italic}
            onPick={(italic) => update((current) => ({ ...current, italic }))}
          />
        </div>
      )}
      {spec.subsets && (
        <div className="fonts-field">
          <span className="fonts-label">
            {translate('fonts.online.subsets')}
            <InfoHint text={translate('fonts.online.subsetsHelp')} />
          </span>
          <div className="fonts-toggles" role="group" aria-label={translate('fonts.online.subsets')}>
            {subsets.map((subset) => (
              <button
                key={subset}
                type="button"
                className={draft.subsets.includes(subset) ? 'fonts-toggle on' : 'fonts-toggle'}
                aria-pressed={draft.subsets.includes(subset)}
                onClick={() =>
                  update((current) => ({
                    ...current,
                    subsets: current.subsets.length === 1 && current.subsets[0] === subset ? current.subsets : toggled(current.subsets, subset),
                  }))
                }
              >
                {subset}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
