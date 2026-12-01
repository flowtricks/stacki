// A connected-CMS cell as a short preview: text as a line (a choice by its
// title), a picture as its thumbnail, a reference as a chip with its
// document's title, a list of references or pictures as chips or thumbnails
// with a count, a group as its values in a line, rich text as its first words.
import type { RemoteAsset, RemoteReferenceOption } from '../../../../../shared/properties/cmsRemote';
import { remoteList, remoteObject, type RemoteType, type RemoteValue } from '../../../../../shared/properties/cmsRemoteSchema';
import { useFormat, useTranslate } from '../../../../lib/i18n/useTranslate';
import { ElementImageIcon } from '../../../../ui/ElementIcons';
import AssetThumb from '../../../../ui/AssetThumb';
import { useProjectImage } from '../../projectImages';
import { cellText } from '../../remoteColumns';
import { assetReference } from '../../RemoteAssetInput';
import { Chips, CountCell, EmptyCell, plainText, PreviewText, SwitchCell } from '../CellParts';
import { TABLE_LIMITS } from '../tableLimits';
import { remoteShownText } from './remoteCells';

export interface RemotePreviewContext {
  readonly assets: ReadonlyMap<string, RemoteAsset>;
  /** The project-relative folder of the entry's file, for an Astro entry's image paths. */
  readonly folder: string | undefined;
  /** Documents a reference may point at, by the types it names; empty until read. */
  readonly referenceOptions: (to: readonly string[]) => readonly RemoteReferenceOption[];
}

export function RemotePreview(props: { readonly type: RemoteType; readonly value: RemoteValue | undefined; readonly context: RemotePreviewContext }) {
  const { type, value, context } = props;
  const translate = useTranslate();
  const format = useFormat();
  switch (type.kind) {
    case 'string':
      if (type.asset === 'image') {
        return <ProjectImage path={typeof value === 'string' ? value : ''} folder={context.folder} />;
      }
      return <PreviewText text={plainText(remoteShownText(type, value) ?? '')} />;
    case 'text':
    case 'url':
    case 'email':
    case 'slug':
      return <PreviewText text={plainText(remoteShownText(type, value) ?? '')} />;
    case 'number':
      return <PreviewText text={typeof value === 'number' ? String(value) : ''} />;
    case 'boolean':
      return <SwitchCell on={value === true} />;
    case 'date':
    case 'datetime':
      return <PreviewText text={typeof value === 'string' && value !== '' ? cellText(value, { translate, format }) : ''} />;
    case 'geopoint': {
      const point = remoteObject(value);
      return <PreviewText text={point === undefined ? '' : `${String(point['lat'] ?? '')}, ${String(point['lng'] ?? '')}`} />;
    }
    case 'object':
      return <PreviewText text={groupLine(value)} dim={true} />;
    case 'image':
      return <CmsImage value={value} context={context} />;
    case 'file': {
      const asset = context.assets.get(assetReference(value) ?? '');
      return <PreviewText text={asset?.filename ?? ''} dim={true} />;
    }
    case 'reference':
      return <ReferenceChips values={value === undefined ? [] : [value]} to={type.to} context={context} />;
    case 'array':
      return <ArrayPreview of={type.of} value={value} context={context} />;
    case 'richText':
      return <PreviewText text={portableWords(value)} />;
    default: {
      const exhaustive: never = type;
      return exhaustive;
    }
  }
}

function ArrayPreview(props: { readonly of: readonly RemoteType[]; readonly value: RemoteValue | undefined; readonly context: RemotePreviewContext }) {
  const list = remoteList(props.value) ?? [];
  const kinds = new Set(props.of.map((member) => member.kind));
  if (kinds.size === 1 && kinds.has('reference')) {
    const to = props.of.flatMap((member) => (member.kind === 'reference' ? member.to : []));
    return <ReferenceChips values={list} to={to} context={props.context} />;
  }
  if (kinds.size === 1 && kinds.has('image')) {
    return (
      <span className="cms-table-image">
        {list.slice(0, TABLE_LIMITS.previewChipsMax).map((entry, index) => (
          <CmsThumb key={index} value={entry} context={props.context} />
        ))}
        {list.length > TABLE_LIMITS.previewChipsMax && <Chips labels={[]} count={list.length - TABLE_LIMITS.previewChipsMax} />}
        {list.length === 0 && <EmptyCell />}
      </span>
    );
  }
  if ([...kinds].every((kind) => kind === 'string' || kind === 'number')) {
    return <Chips labels={list.slice(0, TABLE_LIMITS.previewChipsMax).map((entry) => String(typeof entry === 'object' ? '' : entry))} count={list.length} />;
  }
  return <CountCell count={list.length} />;
}

function ReferenceChips(props: { readonly values: readonly RemoteValue[]; readonly to: readonly string[]; readonly context: RemotePreviewContext }) {
  const options = props.context.referenceOptions(props.to);
  const labels = props.values.slice(0, TABLE_LIMITS.previewChipsMax).map((value) => {
    const id = remoteObject(value)?.['_ref'];
    return typeof id === 'string' ? (options.find((option) => option.id === id)?.title ?? id) : '';
  });
  return <Chips labels={labels} count={props.values.length} />;
}

function CmsImage(props: { readonly value: RemoteValue | undefined; readonly context: RemotePreviewContext }) {
  const asset = props.context.assets.get(assetReference(props.value) ?? '');
  if (asset === undefined) {
    return <EmptyCell />;
  }
  return (
    <span className="cms-table-image">
      <CmsThumb value={props.value} context={props.context} />
      <span className="cms-table-text is-dim">{asset.filename}</span>
    </span>
  );
}

// A CMS's picture asked of its image service at the cell's size, so a row loads a thumbnail, not the upload.
function CmsThumb(props: { readonly value: RemoteValue | undefined; readonly context: RemotePreviewContext }) {
  const asset = props.context.assets.get(assetReference(props.value) ?? '');
  if (asset === undefined) {
    return (
      <span className="cms-table-thumb is-placeholder">
        <ElementImageIcon size={12} />
      </span>
    );
  }
  return (
    <span className="cms-table-thumb">
      <img src={thumbnailURL(asset.url)} alt="" loading="lazy" draggable={false} />
    </span>
  );
}

function thumbnailURL(url: string): string {
  try {
    const address = new URL(url);
    if (address.hostname === 'cdn.sanity.io') {
      address.searchParams.set('w', '64');
      address.searchParams.set('h', '64');
      address.searchParams.set('fit', 'crop');
      address.searchParams.set('auto', 'format');
    }
    return address.toString();
  } catch {
    return url;
  }
}

// An Astro entry's picture, a path relative to its file, found among the project's files.
function ProjectImage(props: { readonly path: string; readonly folder: string | undefined }) {
  const file = useProjectImage(props.path === '' ? undefined : projectPath(props.folder, props.path));
  if (props.path === '') {
    return <EmptyCell />;
  }
  return (
    <span className="cms-table-image">
      {file === undefined ? (
        <span className="cms-table-thumb is-placeholder">
          <ElementImageIcon size={12} />
        </span>
      ) : (
        <AssetThumb file={file} className="cms-table-thumb" downscale={{ key: `${file.abs}:${file.modifiedMs ?? file.size}` }} />
      )}
      <span className="cms-table-text is-dim">{props.path.split('/').at(-1)}</span>
    </span>
  );
}

/** A path relative to a folder, as a project path: `./a.png` beside `src/content/blog/` is `src/content/blog/a.png`. */
export function projectPath(folder: string | undefined, path: string): string {
  if (folder === undefined || path.startsWith('/')) {
    return path.replace(/^\/+/, '');
  }
  const parts = folder.split('/').filter((part) => part !== '');
  // A path has as many segments as its text has characters at most, so the walk is bounded by it.
  for (const segment of path.split('/')) {
    if (segment === '..') {
      parts.pop();
    } else if (segment !== '.' && segment !== '') {
      parts.push(segment);
    }
  }
  return parts.join('/');
}

function groupLine(value: RemoteValue | undefined): string {
  const object = remoteObject(value);
  if (object === undefined) {
    return '';
  }
  return Object.entries(object)
    .filter(([key, entry]) => !key.startsWith('_') && (typeof entry === 'string' || typeof entry === 'number'))
    .slice(0, 4)
    .map(([, entry]) => String(entry))
    .join(' · ');
}

// Rich text's words: every `text` in its tree (Portable Text's spans, Lexical's
// text nodes), in order, until the preview has enough. The walk is iterative and
// visits a bounded number of nodes, so a huge body costs no more than a short one.
const RICH_NODES_MAX = 2_000;

function portableWords(value: RemoteValue | undefined): string {
  const words: string[] = [];
  let length = 0;
  const stack: RemoteValue[] = value === undefined ? [] : [value];
  for (let visited = 0; visited < RICH_NODES_MAX && stack.length > 0 && length < TABLE_LIMITS.previewCharsMax; visited++) {
    const node = stack.pop();
    const list = remoteList(node);
    const object = remoteObject(node);
    if (list !== undefined) {
      stack.push(...[...list].reverse());
    } else if (object !== undefined) {
      const text = object['text'];
      if (typeof text === 'string') {
        words.push(text);
        length += text.length;
      }
      const children = object['children'] ?? object['root'];
      if (children !== undefined) {
        stack.push(children);
      }
    }
  }
  return words.join(' ');
}
