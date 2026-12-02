// One configured font: its name, where it comes from, its weights and styles, the size of its files, the roles
// it plays ("Used as") and, opened, every place that uses it. A place is listed only when it was found: the
// card says "No uses found", never "Unused", since code may use a font in ways a read cannot see.
import { useState } from 'react';
import type { FontFamilyView } from '../../../shared/properties/fonts/fontsContract';
import { useFormat, useTranslate } from '../../lib/i18n/useTranslate';
import { CodeInline } from '../../ui/CodeBlock';
import { ChevronDownIcon, ChevronRightIcon } from '../../ui/Icons';
import { SeoChip } from '../../ui/seo/SeoFrame';
import { PROVIDER_KEYS } from './fontsText';

type Family = Extract<FontFamilyView, { readonly kind: 'family' }>;

const SAMPLE = 'Aa'; // i18n-ignore: a type specimen, the same in every language.

function weightsOf(family: Family): readonly string[] {
  const fromFaces = family.faces.flatMap((face) => (face.weight === undefined ? [] : [face.weight]));
  return [...new Set(family.weights ?? fromFaces)];
}

function Details({ family }: { readonly family: Family }) {
  const translate = useTranslate();
  const { formatBytes, formatList } = useFormat();
  const weights = weightsOf(family);
  const italic = family.faces.some((face) => face.style === 'italic') || (family.styles ?? []).includes('italic');
  const sizes = family.faces.map((face) => face.bytes);
  const known = sizes.every((size) => size !== undefined) && sizes.length > 0;
  const total = sizes.reduce<number>((sum, size) => sum + (size ?? 0), 0);
  return (
    <div className="fonts-card-facts">
      <span>{translate(PROVIDER_KEYS[family.provider])}</span>
      {weights.length > 0 && <span>{translate('fonts.card.weights', { weights: formatList(weights, 'and') })}</span>}
      {italic && <span>{translate('fonts.card.italic')}</span>}
      {known && <span>{formatBytes(total)}</span>}
    </div>
  );
}

export function FontCard({ family }: { readonly family: FontFamilyView }) {
  const translate = useTranslate();
  const [open, setOpen] = useState(false);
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
  const tags = family.uses.filter((use) => use.kind === 'tag').length;
  const Chevron = open ? ChevronDownIcon : ChevronRightIcon;
  return (
    <div className="seo-card fonts-card" data-font={family.cssVariable}>
      <button type="button" className="fonts-card-head" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span className="fonts-sample" aria-hidden="true">
          {SAMPLE}
        </span>
        <span className="fonts-card-title">
          <span className="seo-row-text">{family.name}</span>
          <Details family={family} />
        </span>
        <Chevron size={12} />
      </button>
      <div className="fonts-card-line">
        <CodeInline text={family.cssVariable} language="css" />
        {family.provider !== 'local' && <SeoChip label={translate('fonts.card.online')} help={translate('fonts.card.onlineHelp')} />}
        {tags === 0 && <SeoChip tone="warn" label={translate('fonts.card.noTag')} help={translate('fonts.card.noTagHelp')} />}
      </div>
      {family.roles.length > 0 && (
        <div className="fonts-card-line">
          <span className="seo-muted">{translate('fonts.card.usedAs')}</span>
          {family.roles.slice(0, 4).map((role) => (
            <CodeInline key={role} text={role} language="css" />
          ))}
          {family.roles.length > 4 && <span className="seo-muted">{translate('fonts.card.more', { count: family.roles.length - 4 })}</span>}
        </div>
      )}
      {open && (
        <div className="fonts-uses">
          {family.uses.length === 0 ? (
            <div className="seo-empty-line">{translate('fonts.card.noUses')}</div>
          ) : (
            family.uses.map((use) => (
              <div key={`${use.kind}:${use.file}:${use.line}`} className="fonts-use">
                <span className="fonts-use-kind">{translate(use.kind === 'tag' ? 'fonts.card.useTag' : 'fonts.card.useCss')}</span>
                <span className="fonts-use-file" title={`${use.file}:${use.line}`}>
                  {use.file.split('/').at(-1)}:{use.line}
                </span>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
}
