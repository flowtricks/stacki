// A rule's path, chosen rather than typed (owner request, 2026-12-03): one searchable menu of the site's pages and
// folders (a folder offered as "folder and everything in it", `/blog/`), the whole site, and Custom…, which opens a
// field for any pattern (`/*.pdf$`, a query string). It follows the Style panel's enum menus (TextWrapRows.tsx
// EnumSelect): a value the menu names shows as that choice; anything else shows as Custom with its text in the field.
// Choosing writes at once; the field writes on Enter or when it loses focus, refused with a toast when it is no path.
import { useState } from 'react';
import { assert } from '../../../shared/core/assert';
import { robotsPath } from '../../../shared/properties/seo/seoValues';
import { useTranslate } from '../../lib/i18n/useTranslate';
import Dropdown, { type DropdownOption } from '../../ui/Dropdown';
import { FileIcon, FolderIcon, GlobeIcon } from '../../ui/Icons';
import { SeoCommitField } from '../../ui/seo/SeoAddField';
import type { PathChoice } from './robotsModel';

/** The menu's own value for Custom…; a rule's path always starts with `/` or `*`, so it is never one. */
export const CUSTOM_PATH = '\u0000custom';
/** The whole site's path. */
const SITE_PATH = '/';
/** Choices the menu lists at most, so a site of thousands of pages stays a list to search. */
const CHOICES_MAX = 2_000;

/** How a rule's path shows: as one of the menu's choices, or as Custom with its text. */
export type RulePathShown = { readonly kind: 'choice'; readonly path: string } | { readonly kind: 'custom'; readonly text: string };

/** The menu's reading of a path: a page, folder or the whole site it lists, else Custom. Pure. */
export function rulePathShown(path: string, choices: readonly PathChoice[]): RulePathShown {
  if (path === SITE_PATH || choices.some((choice) => choice.path === path)) {
    return { kind: 'choice', path };
  }
  return { kind: 'custom', text: path };
}

export function RulePathPicker(props: {
  readonly path: string;
  readonly choices: readonly PathChoice[];
  readonly disabled: boolean;
  readonly onCommit: (path: string) => void;
}) {
  const translate = useTranslate();
  // Custom… chosen while the path is still one of the choices: the field opens on that path to type over.
  const [forceCustom, setForceCustom] = useState(false);
  const shown = rulePathShown(props.path, props.choices);
  const custom = forceCustom || shown.kind === 'custom';
  const options: DropdownOption<string>[] = [
    { value: SITE_PATH, label: SITE_PATH, hint: translate('seo.robots.pattern.site'), icon: <GlobeIcon size={12} /> },
    ...props.choices.slice(0, CHOICES_MAX).map((choice) => ({
      value: choice.path,
      label: choice.path,
      ...(choice.folder ? { hint: translate('seo.robots.rule.folderAll') } : {}),
      icon: choice.folder ? <FolderIcon size={12} /> : <FileIcon size={12} />,
    })),
    { value: CUSTOM_PATH, label: translate('seo.robots.rule.custom') },
  ];
  assert(options.length >= 2, 'RulePathPicker: the menu offers the whole site and Custom at least');
  return (
    <span className={custom ? 'robots-path-picker robots-path-custom' : 'robots-path-picker'} data-robots-path-picker={custom ? 'custom' : 'choice'}>
      <Dropdown<string>
        ariaLabel={translate('seo.robots.rule.path')}
        className="robots-path-menu"
        menuWidthMin={240}
        searchable
        searchPlaceholder={translate('seo.robots.rule.search')}
        value={custom ? CUSTOM_PATH : props.path}
        options={options}
        disabled={props.disabled}
        onChange={(next) => {
          if (next === CUSTOM_PATH) {
            setForceCustom(true);
            return;
          }
          setForceCustom(false);
          if (next !== props.path) {
            props.onCommit(next);
          }
        }}
      />
      {custom && (
        <SeoCommitField
          label={translate('seo.robots.rule.path')}
          value={props.path}
          placeholder="/*.pdf$"
          invalid={translate('seo.input.path')}
          parse={robotsPath}
          disabled={props.disabled}
          onCommit={props.onCommit}
        />
      )}
    </span>
  );
}
