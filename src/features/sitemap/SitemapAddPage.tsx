// "Other addresses" for a generated sitemap: a field that takes a page's address (a path on the site, or a full
// address on its origin), and a picker of the project's pages the sitemap leaves out. Picking a hidden page shows
// it again (the same change as its row's Show in sitemap); picking a content group whose pages the build cannot
// list by itself puts its folder in the field, to finish with the page's address. A refused address stays in the
// field and a toast says why; nothing is sent. The added addresses are rows of the page list, with the link icon.
import { useRef, useState } from 'react';
import { assert } from '../../../shared/core/assert';
import type { MessageKey } from '../../lib/i18n/localeContext';
import { useTranslate } from '../../lib/i18n/useTranslate';
import Dropdown, { type DropdownOption } from '../../ui/Dropdown';
import { reportErrorToast } from '../../ui/errorNotices';
import { CmsIcon, FileIcon } from '../../ui/Icons';
import TipAnchor from '../../ui/TipAnchor';
import { SeoSection } from '../../ui/seo/SeoFrame';
import { sitemapAddress, type AddressRefusal } from './sitemapAddress';
import { groupFolder } from './sitemapHiding';
import type { PageItem } from './sitemapTree';
import type { HideTool } from './useSitemapHiding';

export const REFUSAL_KEYS: Readonly<Record<AddressRefusal, MessageKey>> = {
  empty: 'seo.sitemap.address.empty',
  'too-long': 'seo.sitemap.address.tooLong',
  invalid: 'seo.sitemap.address.invalid',
  'needs-site': 'seo.sitemap.address.needsSite',
  'other-site': 'seo.sitemap.address.otherSite',
  duplicate: 'seo.sitemap.address.duplicate',
};

/** The most pages the picker lists; a site with more finds them by searching the list above. */
export const ADD_CHOICES_MAX = 200;

export interface AddChoice {
  readonly value: string;
  readonly kind: 'hidden' | 'content';
  readonly item: PageItem;
}

/** The pages a person may want to add: those hidden now, and content groups whose pages the build cannot list. */
export function addChoices(items: readonly PageItem[]): readonly AddChoice[] {
  const choices: AddChoice[] = [];
  for (const item of items) {
    if (choices.length >= ADD_CHOICES_MAX) {
      break;
    }
    if (item.kind === 'page' && item.origin === undefined && item.listed === 'out') {
      choices.push({ value: `hidden:${item.path}`, kind: 'hidden', item });
    }
    const unknownPages = item.kind === 'dynamic' && (item.route?.pages.length ?? 0) === 0;
    if (unknownPages && item.listed !== 'out' && groupFolder(item.path) !== undefined) {
      choices.push({ value: `content:${item.path}`, kind: 'content', item });
    }
  }
  assert(choices.length <= ADD_CHOICES_MAX, 'The picker is bounded');
  return choices;
}

/** The text that typing an address of the group starts from: its folder, with a closing slash. */
export function groupStart(item: PageItem): string {
  const folder = groupFolder(item.path);
  assert(folder !== undefined, 'Only a group in a plain folder is offered');
  return `${folder}/`;
}

export function SitemapAddPage(props: {
  readonly items: readonly PageItem[];
  readonly site: string | undefined;
  /** Every address the sitemap lists or adds already. */
  readonly listed: readonly string[];
  readonly hide: HideTool | undefined;
  readonly onAdd: (url: string) => void;
}) {
  const translate = useTranslate();
  const [value, setValue] = useState('');
  const field = useRef<HTMLInputElement>(null);
  const choices = addChoices(props.items);
  const add = (): void => {
    const parsed = sitemapAddress(value, { site: props.site, listed: props.listed });
    if (!parsed.ok) {
      reportErrorToast(translate(REFUSAL_KEYS[parsed.error]));
      return;
    }
    props.onAdd(parsed.value);
    setValue('');
  };
  const pick = (picked: string): void => {
    const choice = choices.find((each) => each.value === picked);
    if (choice === undefined) {
      return;
    }
    if (choice.kind === 'content') {
      setValue(groupStart(choice.item));
      field.current?.focus();
      return;
    }
    const action = props.hide?.({ kind: 'page', page: choice.item }, 'show');
    if (action === undefined || !action.enabled) {
      reportErrorToast(action?.tip ?? translate('seo.sitemap.block.notAllowed'));
      return;
    }
    action.run();
  };
  const options: readonly DropdownOption<string>[] = choices.map((choice) => ({
    value: choice.value,
    label: choice.kind === 'content' ? (choice.item.route?.label ?? choice.item.path) : choice.item.path,
    description: translate(choice.kind === 'content' ? 'seo.sitemap.addPage.content' : 'seo.sitemap.addPage.hidden'),
    icon: choice.kind === 'content' ? <CmsIcon size={14} /> : <FileIcon size={14} />,
    keywords: choice.item.path,
  }));
  return (
    <SeoSection title={translate('seo.sitemap.extra')} help={translate('seo.sitemap.extraHelp')}>
      <form
        className="seo-add sitemap-add"
        data-sitemap-add
        onSubmit={(event) => {
          event.preventDefault();
          add();
        }}
      >
        <input
          ref={field}
          type="text"
          value={value}
          placeholder={translate('seo.sitemap.extra.pathPlaceholder')}
          aria-label={translate('seo.sitemap.extra')}
          spellCheck={false}
          autoComplete="off"
          onChange={(event) => setValue(event.target.value)}
        />
        <button type="submit" className="seo-button" disabled={value.trim().length === 0}>
          {translate('seo.add')}
        </button>
      </form>
      {options.length > 0 && (
        <TipAnchor text={translate('seo.sitemap.addPageHelp')} className="sitemap-add-pick">
          <Dropdown<string>
            ariaLabel={translate('seo.sitemap.addPage')}
            className="sitemap-add-picker"
            value=""
            placeholder={translate('seo.sitemap.addPage')}
            options={options}
            optionLayout="stacked"
            searchable={options.length > 8}
            menuWidthMin={260}
            onChange={pick}
          />
        </TipAnchor>
      )}
    </SeoSection>
  );
}
