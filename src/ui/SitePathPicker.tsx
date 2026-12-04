// A path on the site, chosen rather than typed (owner request, 2026-12-03): one searchable menu of the site's pages and
// folders (a folder offered as "folder and everything in it", `/blog/`), optionally the whole site, and optionally
// Custom…, which opens the caller's own field for any other text (a pattern, a query string, an old address no page
// has). It follows the Style panel's enum menus (TextWrapRows.tsx EnumSelect): a value the menu names shows as that
// choice; anything else shows as Custom with its text in the field. A choice is handed back at once; the field's
// writes are the caller's (robots.txt commits on Enter or blur, the redirect dialog as it is typed). Used by
// robots.txt's rules (robots/RulePathPicker.tsx) and the redirect dialog's From and To.
import { useState, type ReactNode } from 'react';
import { assert } from '../../shared/core/assert';
import Dropdown, { type DropdownOption } from './Dropdown';
import { FileIcon, FolderIcon, GlobeIcon } from './Icons';
import './sitePathPicker.css';

/** A page or a folder holding pages, as the menu lists it. */
export interface SitePathChoice {
  readonly path: string;
  readonly folder: boolean;
}

/** The menu's own value for Custom…; a site path always starts with `/`, `*` or a scheme, so it is never one. */
export const CUSTOM_PATH = '\u0000custom';
/** The whole site's path. */
export const SITE_PATH = '/';
/** Choices the menu lists at most, so a site of thousands of pages stays a list to search. */
const CHOICES_MAX = 2_000;

/** How a path shows: as one of the menu's choices, or as Custom with its text. */
export type SitePathShown = { readonly kind: 'choice'; readonly path: string } | { readonly kind: 'custom'; readonly text: string };

/** The menu's reading of a path: a page, a folder or (where offered) the whole site it lists, else Custom. Pure. */
export function sitePathShown(path: string, choices: readonly SitePathChoice[], options: { readonly site: boolean }): SitePathShown {
  if (options.site && path === SITE_PATH) {
    return { kind: 'choice', path };
  }
  if (path !== '' && choices.some((choice) => choice.path === path)) {
    return { kind: 'choice', path };
  }
  return { kind: 'custom', text: path };
}

/** Every page, and every folder that holds pages (`/blog/` for `/blog/first-post`), from page paths. Pure, bounded. */
export function sitePathChoices(pages: readonly string[]): readonly SitePathChoice[] {
  const folders = new Set<string>();
  const single: SitePathChoice[] = [];
  for (const page of pages.slice(0, CHOICES_MAX)) {
    const parts = page.split('/').filter((part) => part !== '');
    for (let length = 1; length < parts.length; length += 1) {
      const folder = parts.slice(0, length);
      if (folder.every((part) => !part.includes('['))) {
        folders.add(`/${folder.join('/')}/`);
      }
    }
    if (!folders.has(page)) {
      single.push({ path: page, folder: false });
    }
  }
  const choices = [...[...folders].map((path) => ({ path, folder: true })), ...single.filter((choice) => !folders.has(choice.path))].sort((left, right) =>
    left.path.localeCompare(right.path),
  );
  assert(choices.length <= CHOICES_MAX * 2, 'sitePathChoices: the choices are bounded');
  return choices;
}

export interface SitePathPickerWords {
  readonly label: string;
  readonly search: string;
  readonly folderAll: string;
  /** The whole site's hint, where the whole site is a choice. */
  readonly site: string | undefined;
  /** What the menu says until a choice is made, where nothing is chosen yet and there is no Custom. */
  readonly placeholder: string | undefined;
}

export function SitePathPicker(props: {
  readonly path: string;
  readonly choices: readonly SitePathChoice[];
  readonly words: SitePathPickerWords;
  readonly disabled: boolean;
  readonly invalid: boolean;
  /** Custom…: its label and the field the caller draws for any other text; undefined for choices only. */
  readonly custom: { readonly label: string; readonly field: ReactNode } | undefined;
  readonly onChoose: (path: string) => void;
}) {
  // Custom… chosen while the path is still one of the choices: the field opens on that path to type over.
  const [forceCustom, setForceCustom] = useState(false);
  const site = props.words.site !== undefined;
  const shown = sitePathShown(props.path, props.choices, { site });
  const custom = props.custom !== undefined && (forceCustom || shown.kind === 'custom');
  const options: DropdownOption<string>[] = [
    ...(props.words.site === undefined ? [] : [{ value: SITE_PATH, label: SITE_PATH, hint: props.words.site, icon: <GlobeIcon size={12} /> }]),
    ...props.choices.slice(0, CHOICES_MAX).map((choice) => ({
      value: choice.path,
      label: choice.path,
      ...(choice.folder ? { hint: props.words.folderAll } : {}),
      icon: choice.folder ? <FolderIcon size={12} /> : <FileIcon size={12} />,
    })),
    ...(props.custom === undefined ? [] : [{ value: CUSTOM_PATH, label: props.custom.label }]),
  ];
  assert(options.length <= CHOICES_MAX + 2, 'SitePathPicker: the menu is bounded');
  return (
    <span className={custom ? 'site-path-picker site-path-custom' : 'site-path-picker'} data-site-path-picker={custom ? 'custom' : 'choice'}>
      <Dropdown<string>
        ariaLabel={props.words.label}
        className="site-path-menu"
        menuWidthMin={240}
        searchable
        searchPlaceholder={props.words.search}
        value={custom ? CUSTOM_PATH : shown.kind === 'choice' ? props.path : ''}
        {...(props.words.placeholder === undefined ? {} : { placeholder: props.words.placeholder })}
        options={options}
        disabled={props.disabled}
        invalid={props.invalid}
        livePreview={false}
        onChange={(next) => {
          if (next === CUSTOM_PATH) {
            setForceCustom(true);
            return;
          }
          setForceCustom(false);
          if (next !== props.path) {
            props.onChoose(next);
          }
        }}
      />
      {custom && props.custom?.field}
    </span>
  );
}
