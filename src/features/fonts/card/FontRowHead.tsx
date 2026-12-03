// A font's one-line row, the whole of a closed card: the "Aa" tile and the name drawn in the font itself, one
// quiet line (weights · styles · where it comes from) and chips for the parts of the site it is used for
// ("Headings", "Code"). The row is one surface (src/ui/rowSurface.css): the button that opens it covers the row
// and draws no fill of its own; the card around it (FontCard.tsx) is that surface. The `{}` button beside it switches the card between these controls and the
// font's code; it is its own button, never nested inside the row's.
import type { RolePurpose } from '../../../../shared/properties/fonts/fontsContract';
import { useFormat, useTranslate } from '../../../lib/i18n/useTranslate';
import type { MessageKey } from '../../../lib/i18n/localeContext';
import { BracesIcon, ChevronDownIcon, ChevronRightIcon, WarningTriangleIcon } from '../../../ui/Icons';
import { Skeleton } from '../../../ui/Skeleton';
import TipAnchor from '../../../ui/TipAnchor';
import { PROVIDER_KEYS, SAMPLE_MISSING_KEYS } from '../fontsText';
import { weightsLine } from '../fontWords';
import type { SampleState } from '../useFontSample';
import type { CardContext, Family } from './cardContext';

const SPECIMEN = 'Aa'; // i18n-ignore: a type specimen, the same in every language.

/** Role chips, in the order a designer reads a page. */
const PURPOSE_CHIPS: readonly { readonly purpose: Exclude<RolePurpose, 'other'>; readonly key: MessageKey }[] = [
  { purpose: 'display', key: 'fonts.role.display' },
  { purpose: 'heading', key: 'fonts.role.heading' },
  { purpose: 'body', key: 'fonts.role.body' },
  { purpose: 'code', key: 'fonts.role.code' },
];

export function rolePurposes(context: CardContext, family: Family): readonly MessageKey[] {
  const purposes = new Set(context.state.roles.filter((role) => role.target === family.cssVariable).map((role) => role.purpose));
  return PURPOSE_CHIPS.filter((chip) => purposes.has(chip.purpose)).map((chip) => chip.key);
}

/** The "Aa" tile: a skeleton while the font loads, the font itself when it can be drawn, a plain "Aa" and why otherwise. */
export function SpecimenTile({ sample, stack, missingTip }: { readonly sample: SampleState; readonly stack: string; readonly missingTip: string | undefined }) {
  if (sample.kind === 'loading') {
    return <Skeleton width="32px" height="32px" radius="6px" />;
  }
  return (
    <TipAnchor text={missingTip} className="fonts-sample-tip">
      <span
        className={sample.kind === 'ready' ? 'fonts-sample ui-row-tile' : 'fonts-sample ui-row-tile plain'}
        style={{ fontFamily: stack }}
        aria-hidden="true"
      >
        {SPECIMEN}
      </span>
    </TipAnchor>
  );
}

export function FontRowHead({
  context,
  family,
  sample,
  stack,
  open,
  code,
  onToggle,
  onCode,
}: {
  readonly context: CardContext;
  readonly family: Family;
  readonly sample: SampleState;
  readonly stack: string;
  readonly open: boolean;
  readonly code: boolean;
  readonly onToggle: () => void;
  readonly onCode: () => void;
}) {
  const translate = useTranslate();
  const { formatList } = useFormat();
  const list = (values: readonly string[]): string => formatList(values, 'and');
  const summary = `${weightsLine(translate, family, list)} · ${translate(PROVIDER_KEYS[family.provider])}`;
  const chips = rolePurposes(context, family);
  const notLoaded = !family.uses.some((use) => use.kind === 'tag');
  const Chevron = open ? ChevronDownIcon : ChevronRightIcon;
  const missingTip = sample.kind === 'missing' ? translate(SAMPLE_MISSING_KEYS[sample.reason]) : undefined;
  return (
    <div className="ui-row-main fonts-row" data-open={open ? 'true' : 'false'}>
      <button
        type="button"
        className="ui-row-trigger fonts-row-trigger"
        aria-expanded={open}
        aria-label={translate('fonts.card.openLabel', { family: family.name })}
        data-row-trigger=""
        onClick={onToggle}
      >
        <SpecimenTile sample={sample} stack={stack} missingTip={missingTip} />
        <span className="fonts-row-text">
          <span className="fonts-row-line">
            <span className="fonts-card-name" style={{ fontFamily: stack }}>
              {family.name}
            </span>
            {chips.length > 0 && (
              <span className="fonts-role-chips" data-roles="">
                {chips.map((key) => (
                  <span key={key} className="fonts-role-chip">
                    {translate(key)}
                  </span>
                ))}
              </span>
            )}
          </span>
          <span className="fonts-row-summary" data-summary="">
            {summary}
          </span>
        </span>
      </button>
      <span className="fonts-row-end">
        {notLoaded && (
          <TipAnchor text={translate('fonts.card.noTagHelp')} className="fonts-row-warn">
            <span tabIndex={0} aria-label={translate('fonts.card.noTag')} data-not-loaded="">
              <WarningTriangleIcon size={12} />
            </span>
          </TipAnchor>
        )}
        <button
          type="button"
          className={code ? 'fonts-code-toggle on' : 'fonts-code-toggle'}
          aria-pressed={code}
          aria-label={translate(code ? 'fonts.code.hide' : 'fonts.code.show', { family: family.name })}
          data-code-toggle=""
          onClick={onCode}
        >
          <BracesIcon size={12} />
        </button>
        <span className="fonts-row-chevron" aria-hidden="true" onClick={onToggle}>
          <Chevron size={12} />
        </span>
      </span>
    </div>
  );
}
