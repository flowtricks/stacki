// What the data picker's Edit row says for each place data can be kept: its
// words, the explanation its tooltip gives (the destination and the file), and
// which icon it carries. Pure, so every kind's row is tested without a screen,
// and exhaustive, so a new kind of DataHome cannot ship without its own row.

import { assert } from '../../../../shared/core/assert';
import type { DataHome, DataHomeCms } from '../../../editor/dataHome/dataHomeTypes';
import type { Translator } from '../../../lib/i18n/localeContext';

/** The icon an Edit row carries: a content collection, the Frontmatter row's, a CMS's logo, a file, or code. */
export type DataEditIcon = 'collection' | 'frontmatter' | 'sanity' | 'payload' | 'file' | 'code';

export interface DataEditOffer {
  readonly label: string;
  /** Where the row goes and the file; undefined while that is still being read. */
  readonly tooltip: string | undefined;
  readonly icon: DataEditIcon;
}

// Brand names stay as the brands write them in every language.
const CMS_NAMES: { readonly [K in DataHomeCms]: string } = {
  sanity: 'Sanity', // i18n-ignore: brand name.
  payload: 'Payload', // i18n-ignore: brand name.
};

/** The Edit row for `name`, kept where `home` says. */
export function dataEditOffer(home: DataHome, name: string, translate: Translator): DataEditOffer {
  assert(name.length > 0, 'dataEditOffer: a name to edit');
  const file = home.file;
  switch (home.kind) {
    case 'frontmatter-variable':
      return {
        label: translate('props.dataHome.edit.frontmatter', { name: home.name }),
        tooltip: translate('props.dataHome.tip.frontmatter', { name: home.name, file }),
        icon: 'frontmatter',
      };
    case 'content-collection':
      return {
        label: translate('props.dataHome.edit.collection', { name }),
        tooltip: translate('props.dataHome.tip.collection', { collection: home.collection, file }),
        icon: 'collection',
      };
    case 'remote-source':
      return {
        label: translate('props.dataHome.edit.remote', { name }),
        tooltip: translate('props.dataHome.tip.remote', { collection: home.collection, file }),
        icon: 'collection',
      };
    case 'cms':
      return {
        label: translate('props.dataHome.edit.cms', { system: CMS_NAMES[home.system] }),
        tooltip: translate('props.dataHome.tip.cms', { collection: home.collection, system: CMS_NAMES[home.system], file }),
        icon: home.system,
      };
    case 'data-file':
      return { label: translate('props.dataHome.edit.dataFile'), tooltip: translate('props.dataHome.tip.dataFile', { file }), icon: 'file' };
    case 'code-only':
      return { label: translate('props.dataHome.edit.code'), tooltip: translate('props.dataHome.tip.code', { name, file }), icon: 'code' };
    default: {
      const exhaustive: never = home;
      return exhaustive;
    }
  }
}

/** The place a destination is, for the toast that offers the way back: "Opened services in Content Collections". */
export function dataHomePlace(home: Exclude<DataHome, { readonly kind: 'code-only' }>, translate: Translator): string {
  switch (home.kind) {
    case 'frontmatter-variable':
      return translate('props.dataPicker.section.frontmatter');
    case 'content-collection':
    case 'remote-source':
      return translate('props.dataPicker.section.collections');
    case 'cms':
      return CMS_NAMES[home.system];
    case 'data-file':
      return home.file;
    default: {
      const exhaustive: never = home;
      return exhaustive;
    }
  }
}
