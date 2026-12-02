// What a row of a mixed list shows before it is opened: the kind of item it
// holds, as the icon at its start, and the words a designer reads it by.
//
// An image row leads with its picture (the project file or hosted address its
// `src` names, a skeleton while the file list arrives, the image icon when the
// value names nothing the panel can show, such as code) and reads as its alt
// text; an image without alt text says so, muted, with the reason in a tooltip
// rather than a line under the row. A text row leads with the text icon and a
// link or other object with its own. Every row keeps the row's one height.
// Only lists with two or more kinds of item draw a look (listItemVariants.ts),
// so a list of one kind is drawn exactly as before.

import { useEffect, useMemo, useState } from 'react';
import type { WireAssetEntry } from '../../../shared/ipc/ipcResults';
import { resolveAssetImport } from '../../ipc/assetBridge';
import { useTranslate } from '../../lib/i18n/useTranslate';
import AssetThumb from '../../ui/AssetThumb';
import { RemoteThumb } from '../../ui/AssetField';
import { assetRelCandidates, isExternalAsset } from '../../ui/assetPath';
import { BracesIcon, TextIcon } from '../../ui/Icons';
import { ElementImageIcon, ElementLinkIcon } from '../../ui/ElementIcons';
import { Skeleton } from '../../ui/Skeleton';
import RichPreview, { hasRichMarkup, richPreviewOf } from '../../ui/richPreview/RichPreview';
import { itemLabel, type Item, type ItemField } from './arrayValue';
import { imageAltOf, imageSourceOf, type ItemVariant } from './listItemVariants';
import { assetImportOf } from './propFieldModel';
import './listRowLook.css';

/** Where a row's picture can be found: the project's files, and the file the list is written in (for an imported image). */
export interface RowAssetContext {
  readonly projectPath: string | undefined;
  readonly filePath: string | undefined;
  readonly imports: unknown;
  /** The project's files; undefined while they are still being read. */
  readonly entries: readonly WireAssetEntry[] | undefined;
}

/** The icon a kind of item leads its rows and its menu entry with. */
export function VariantIcon({ variant, size = 12 }: { readonly variant: ItemVariant; readonly size?: number }) {
  const look = variant.look;
  switch (look) {
    case 'text':
      return <TextIcon size={size} />;
    case 'image':
      return <ElementImageIcon size={size} />;
    case 'link':
      return <ElementLinkIcon size={size} />;
    case 'object':
      return <BracesIcon size={size} />;
    default: {
      const exhaustive: never = look;
      return exhaustive;
    }
  }
}

/** The start of a mixed list's row: the picture for an image, the kind's icon otherwise, nothing for code. */
export function RowLeading({ item, variant, assets }: { readonly item: Item; readonly variant: ItemVariant | undefined; readonly assets: RowAssetContext }) {
  if (variant === undefined) {
    return undefined;
  }
  if (variant.look === 'image') {
    return <RowThumb source={imageSourceOf(item, variant)} assets={assets} />;
  }
  return <VariantIcon variant={variant} />;
}

/** The words of a mixed list's row: an image's alt text, or "No alt text", muted, explained by a tooltip. */
export function RowWords({ item, variant }: { readonly item: Item; readonly variant: ItemVariant | undefined }) {
  const translate = useTranslate();
  if (variant?.look === 'image') {
    const alt = imageAltOf(item);
    if (alt !== undefined) {
      return <>{alt}</>;
    }
    return (
      <span className="list-field-blank" title={translate('props.list.noAltTip')}>
        {translate('props.list.noAlt')}
      </span>
    );
  }
  return <RowLabel item={item} />;
}

/**
 * The words of a list row: the item's label, drawn as it reads when it is
 * words holding markup (`every pet gets a <em>proper</em> hello`), and as it
 * is written otherwise, so a list of plain words looks as it always did. Code
 * (`greeting`) is never read as markup. An empty item says so, muted.
 */
export function RowLabel({ item }: { readonly item: Item }) {
  const translate = useTranslate();
  const label = itemLabel(item);
  if (label === '') {
    return <span className="list-field-blank">{translate('props.conditional.empty')}</span>;
  }
  if (labelIsWords(item, label) && hasRichMarkup(label)) {
    return <RichPreview source={label} />;
  }
  return <>{label}</>;
}

/** A row's label as plain words, for an accessible name such as "Remove …": markup is read, never spoken as tags. */
export function rowLabelPlain(item: Item): string {
  const label = itemLabel(item);
  return labelIsWords(item, label) && hasRichMarkup(label) ? richPreviewOf(label).plain : label;
}

// Whether the label an item is read by is words in quotes rather than code: a
// quoted item, or an object whose label comes from a quoted field.
function labelIsWords(item: Item, label: string): boolean {
  if (item.fields === undefined) {
    return item.quote !== undefined;
  }
  return item.fields.some((field) => field.quote !== undefined && String(field.text) === label);
}

// The picture an image row's `src` names. A word is a path or an address; code
// is an imported image, found through the import that names it.
function RowThumb({ source, assets }: { readonly source: ItemField | undefined; readonly assets: RowAssetContext }) {
  const text = source?.text.trim() ?? '';
  const imported = source !== undefined && source.quote === undefined ? assetImportOf(text, assets.imports) : undefined;
  const importedRel = useImportedRel(imported?.spec, assets);
  const words = source?.quote !== undefined ? text : '';
  const candidates = useMemo(() => (importedRel === undefined ? assetRelCandidates(words) : [importedRel]), [importedRel, words]);
  const entry = useMemo(() => {
    for (const candidate of candidates) {
      const found = assets.entries?.find((own) => !own.isDir && own.rel === candidate);
      if (found !== undefined && !found.isDir) {
        return found;
      }
    }
    return undefined;
  }, [candidates, assets.entries]);
  if (words !== '' && isExternalAsset(words)) {
    return (
      <span className="list-field-thumb">
        <RemoteThumb url={words} hint="image" />
      </span>
    );
  }
  if (entry !== undefined) {
    return <AssetThumb file={entry} className="list-field-thumb" />;
  }
  // The files are still being read, or the import resolved: hold the box with a skeleton, never words.
  const waiting = candidates.length > 0 && (assets.entries === undefined || importedRel === PENDING);
  if (waiting) {
    return (
      <span className="list-field-thumb">
        <Skeleton width="100%" height="100%" radius="0" />
      </span>
    );
  }
  return <ElementImageIcon size={12} />;
}

const PENDING = '\u0000pending';

// The project file an imported image (`import paw from '../assets/paw.jpg'`) names, once main has resolved it.
function useImportedRel(spec: string | undefined, assets: RowAssetContext): string | undefined {
  const [rel, setRel] = useState<string | undefined>(undefined);
  const { projectPath, filePath } = assets;
  useEffect(() => {
    if (spec === undefined || projectPath === undefined || filePath === undefined) {
      setRel(undefined);
      return undefined;
    }
    let live = true;
    setRel(PENDING);
    void resolveAssetImport(projectPath, filePath, spec).then((result) => {
      if (live) {
        setRel(result.ok ? result.rel : undefined);
      }
    });
    return () => {
      live = false;
    };
  }, [spec, projectPath, filePath]);
  return rel;
}
