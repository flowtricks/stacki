// One configured font as a designer sees it: its name and an "Aa" drawn in the font itself, its weights in words
// ("Regular, Bold · Italic") and one quiet line saying what it is used for. Opened, it shows a sample in the font
// (the person's own text, kept per project), the weights and italic as chips drawn in each weight, and what can
// be done: replace it, rename it (uploaded fonts), use it for a role such as body text, remove it. The CSS
// variable, the roles and every place that uses it are details at the bottom. Explanations are tips on the text
// itself; a font that cannot be drawn shows a plain "Aa" with the reason as its tip.
import { useState } from 'react';
import type { CatalogFamily } from '../../../shared/properties/fonts/fontCatalog';
import type { FontFamilyView, FontsState } from '../../../shared/properties/fonts/fontsContract';
import { useFormat, useTranslate } from '../../lib/i18n/useTranslate';
import type { FontsHost } from '../../lib/fontsHost';
import { CodeInline } from '../../ui/CodeBlock';
import Dropdown from '../../ui/Dropdown';
import { ChevronDownIcon, ChevronRightIcon, PencilIcon, ReplaceIcon, TrashIcon } from '../../ui/Icons';
import { Skeleton } from '../../ui/Skeleton';
import TipAnchor from '../../ui/TipAnchor';
import { SeoChip } from '../../ui/seo/SeoFrame';
import type { FontAction } from './fontActions';
import { previewStack } from './fontFaces';
import { PROVIDER_KEYS, SAMPLE_MISSING_KEYS } from './fontsText';
import { usageLine, weightsLine } from './fontWords';
import { useFontSample } from './useFontSample';
import { WeightsControl } from './WeightsControl';

type Family = Extract<FontFamilyView, { readonly kind: 'family' }>;

const SPECIMEN = 'Aa'; // i18n-ignore: a type specimen, the same in every language.

function backupOf(family: Family): string {
  const last = family.fallbacks?.at(-1);
  return last === 'serif' || last === 'monospace' ? last : 'sans-serif';
}

export interface CardContext {
  readonly host: FontsHost;
  readonly state: FontsState;
  readonly canChange: boolean;
  /** Whether the person agreed to contact Fontsource, so online fonts may be previewed from there. */
  readonly online: boolean;
  readonly catalog: readonly CatalogFamily[] | undefined;
  readonly sampleText: string;
  readonly setSampleText: (text: string) => void;
  readonly act: (action: FontAction) => void;
}

const NO_ROLE = '';

function RolePicker({ context, family }: { readonly context: CardContext; readonly family: Family }) {
  const translate = useTranslate();
  const roles = context.state.roles.filter((role) => role.editable && role.target !== family.cssVariable);
  if (!context.canChange || roles.length === 0) {
    return undefined;
  }
  const options = [{ value: NO_ROLE, label: translate('fonts.card.useFor') }, ...roles.map((role) => ({ value: role.variable, label: role.variable }))];
  return (
    <Dropdown<string>
      ariaLabel={translate('fonts.card.useFor')}
      value={NO_ROLE}
      options={options}
      onChange={(role) => {
        if (role === NO_ROLE) {
          return;
        }
        context.act({
          kind: 'review',
          title: translate('fonts.change.connectTitle', { role, family: family.name }),
          deleteSwitch: false,
          state: context.state,
          changeOf: (current) => ({ kind: 'connect', revision: current.revision, role, cssVariable: family.cssVariable }),
        });
      }}
    />
  );
}

function Actions({ context, family }: { readonly context: CardContext; readonly family: Family }) {
  const translate = useTranslate();
  if (!context.canChange) {
    return undefined;
  }
  return (
    <div className="fonts-card-actions">
      <button
        type="button"
        className="seo-button"
        data-action="replace"
        onClick={() =>
          context.act({
            kind: 'add',
            start: {
              mode: { kind: 'replace', cssVariable: family.cssVariable, family: family.name },
              cssVariable: undefined,
              tag: 'exists',
              search: undefined,
              files: [],
            },
          })
        }
      >
        <ReplaceIcon size={12} />
        {translate('fonts.card.replace')}
      </button>
      {family.provider === 'local' && (
        <button
          type="button"
          className="seo-button"
          data-action="rename"
          onClick={() => context.act({ kind: 'rename', cssVariable: family.cssVariable, family: family.name })}
        >
          <PencilIcon size={12} />
          {translate('fonts.card.rename')}
        </button>
      )}
      <RolePicker context={context} family={family} />
      <button
        type="button"
        className="seo-button fonts-danger"
        data-action="remove"
        onClick={() =>
          context.act({
            kind: 'review',
            title: translate('fonts.change.removeTitle', { family: family.name }),
            deleteSwitch: family.provider === 'local',
            state: context.state,
            changeOf: (current, options) => ({ kind: 'remove', revision: current.revision, cssVariable: family.cssVariable, deleteFiles: options.deleteFiles }),
          })
        }
      >
        <TrashIcon size={12} />
        {translate('fonts.card.remove')}
      </button>
    </div>
  );
}

function Details({ family }: { readonly family: Family }) {
  const translate = useTranslate();
  return (
    <div className="fonts-details">
      <div className="fonts-card-line">
        <span className="seo-muted">{translate('fonts.card.variable')}</span>
        <CodeInline text={family.cssVariable} language="css" />
      </div>
      {family.roles.length > 0 && (
        <div className="fonts-card-line">
          <span className="seo-muted">{translate('fonts.card.usedAs')}</span>
          {family.roles.map((role) => (
            <CodeInline key={role} text={role} language="css" />
          ))}
        </div>
      )}
      <div className="fonts-uses">
        {family.uses.length === 0 ? (
          <div className="seo-empty-line">{translate('fonts.card.noUses')}</div>
        ) : (
          family.uses.map((use) => (
            <div key={`${use.kind}:${use.file}:${use.line}`} className="fonts-use">
              <span className="fonts-use-kind">{translate(use.kind === 'tag' ? 'fonts.card.useTag' : 'fonts.card.useCss')}</span>
              <TipAnchor text={`${use.file}:${use.line}`} className="fonts-use-file">
                {use.file.split('/').at(-1)}:{use.line}
              </TipAnchor>
            </div>
          ))
        )}
      </div>
    </div>
  );
}

export function FontCard({ family, context }: { readonly family: FontFamilyView; readonly context: CardContext }) {
  const translate = useTranslate();
  if (family.kind === 'code') {
    return (
      <div className="seo-card fonts-card">
        <div className="seo-row">
          <span className="seo-row-name">{translate('fonts.card.code')}</span>
          <SeoChip label={translate('fonts.card.cantCheck')} help={translate('fonts.card.codeHelp')} />
        </div>
      </div>
    );
  }
  return <ConfiguredCard family={family} context={context} />;
}

function ConfiguredCard({ family, context }: { readonly family: Family; readonly context: CardContext }) {
  const translate = useTranslate();
  const { formatList } = useFormat();
  const [open, setOpen] = useState(false);
  const sample = useFontSample(context.host, { cssVariable: family.cssVariable, revision: context.state.revision, online: context.online });
  const stack = previewStack(sample.kind === 'ready' ? sample.family : undefined, backupOf(family));
  const Chevron = open ? ChevronDownIcon : ChevronRightIcon;
  const list = (values: readonly string[]): string => formatList(values, 'and');
  const status = translate(PROVIDER_KEYS[family.provider]);
  const statusTip = family.provider === 'local' ? undefined : translate('fonts.card.onlineHelp');
  const usage = usageLine(translate, context.state, family, list);
  const notLoaded = !family.uses.some((use) => use.kind === 'tag');
  const catalogFamily = context.catalog?.find((each) => each.family.toLowerCase() === family.name.toLowerCase());
  return (
    <div className="seo-card fonts-card" data-font={family.cssVariable} data-sample={sample.kind}>
      <button type="button" className="fonts-card-head" aria-expanded={open} onClick={() => setOpen(!open)}>
        {sample.kind === 'loading' ? (
          <Skeleton width="36px" height="36px" radius="8px" />
        ) : (
          <TipAnchor text={sample.kind === 'missing' ? translate(SAMPLE_MISSING_KEYS[sample.reason]) : undefined} className="fonts-sample-tip">
            <span className={sample.kind === 'ready' ? 'fonts-sample' : 'fonts-sample plain'} style={{ fontFamily: stack }} aria-hidden="true">
              {SPECIMEN}
            </span>
          </TipAnchor>
        )}
        <span className="fonts-card-title">
          <span className="fonts-card-name" style={{ fontFamily: stack }}>
            {family.name}
          </span>
          <span className="fonts-card-facts">{weightsLine(translate, family, list)}</span>
          <TipAnchor
            text={statusTip === undefined ? `${status} · ${usage}` : `${status} · ${usage}. ${statusTip}`}
            className="fonts-card-facts fonts-card-status"
          >
            {`${status} · ${usage}`}
          </TipAnchor>
          {notLoaded && (
            <TipAnchor text={translate('fonts.card.noTagHelp')} className="fonts-card-facts fonts-warn-text">
              {translate('fonts.card.noTag')}
            </TipAnchor>
          )}
        </span>
        <Chevron size={12} />
      </button>
      {open && (
        <div className="fonts-card-body">
          <input
            type="text"
            className="fonts-sample-input"
            aria-label={translate('fonts.card.sampleLabel')}
            value={context.sampleText}
            maxLength={200}
            placeholder={translate('fonts.card.samplePlaceholder')}
            onChange={(event) => context.setSampleText(event.target.value)}
          />
          <div className="fonts-sample-text" style={{ fontFamily: stack }} data-sample-text="">
            {context.sampleText.length === 0 ? translate('fonts.card.samplePlaceholder') : context.sampleText}
          </div>
          <WeightsControl state={context.state} family={family} fontFamily={stack} catalog={catalogFamily} canChange={context.canChange} act={context.act} />
          <Actions context={context} family={family} />
          <Details family={family} />
        </div>
      )}
    </div>
  );
}
