// The popover under a selected image in a Markdown body: its alt text, title, link and caption, and in MDX whether it
// is Astro's optimized `<Image />` with the settings the project's Astro supports (astroImageSettings.ts). Replace and
// Remove sit in its header. Every field writes as it is typed; the image itself only wears the editor's selection ring
// (HtmlImages.tsx), never a fill over the picture.
import { useLayoutEffect, useState, type ReactNode } from 'react';
import type { AstroImageProp } from '../../shared/page/markdownAstro';
import type { MessageKey } from '../lib/i18n/localeContext';
import { useTranslate } from '../lib/i18n/useTranslate';
import { ASTRO_FITS, ASTRO_LAYOUTS, ASTRO_LOADINGS, settingValue, supportedSettings, withSetting, type AstroImageSetting } from './astroImageSettings';
import Dropdown from './Dropdown';
import { ReplaceIcon, TrashIcon } from './Icons';
import { RICH_IMAGE_LIMITS } from './richTextImages';
import { IMAGE_EDIT_LIMITS, type ImageFacts } from './richImageEdits';
import { Switch } from './Switch';

/** What the popover may offer: the format decides Optimized, the project's Astro decides its settings. */
export interface ImagePopoverScope {
  /** Markdown's title, link and caption: off for an HTML field, which edits alt text alone. */
  readonly markdown: boolean;
  /** An MDX body, where an image can be Astro's `<Image />`. */
  readonly mdx: boolean;
  readonly astroVersion: string | undefined;
}

export interface ImagePopoverChange {
  readonly alt?: string;
  readonly title?: string;
  readonly href?: string;
  readonly caption?: string;
  /** The `<Image />` settings; null-free: `'markdown'` turns the image back into Markdown. */
  readonly astro?: readonly AstroImageProp[] | 'markdown';
}

const LAYOUT_LABELS = {
  constrained: 'ui.htmlImage.layoutConstrained',
  'full-width': 'ui.htmlImage.layoutFullWidth',
  fixed: 'ui.htmlImage.layoutFixed',
  none: 'ui.htmlImage.layoutNone',
} as const satisfies Record<(typeof ASTRO_LAYOUTS)[number], MessageKey>;
const FIT_LABELS = {
  cover: 'ui.htmlImage.fitCover',
  contain: 'ui.htmlImage.fitContain',
  fill: 'ui.htmlImage.fitFill',
  none: 'ui.htmlImage.fitNone',
  'scale-down': 'ui.htmlImage.fitScaleDown',
} as const satisfies Record<(typeof ASTRO_FITS)[number], MessageKey>;
const LOADING_LABELS = { lazy: 'ui.htmlImage.loadingLazy', eager: 'ui.htmlImage.loadingEager' } as const satisfies Record<
  (typeof ASTRO_LOADINGS)[number],
  MessageKey
>;
const SETTING_LABELS = {
  width: 'ui.htmlImage.width',
  height: 'ui.htmlImage.height',
  layout: 'ui.htmlImage.layout',
  fit: 'ui.htmlImage.fit',
  position: 'ui.htmlImage.position',
  loading: 'ui.htmlImage.loading',
  priority: 'ui.htmlImage.priority',
  class: 'ui.htmlImage.class',
} as const satisfies Record<AstroImageSetting, MessageKey>;

export function HtmlImagePopover(props: {
  readonly facts: ImageFacts;
  readonly scope: ImagePopoverScope;
  readonly place: { readonly top: number; readonly left: number };
  /** The image's box in the field, which the popover sits under, or above when there is no room under it. */
  readonly ring: { readonly top: number; readonly height: number };
  readonly onChange: (change: ImagePopoverChange) => void;
  readonly onReplace: () => void;
  readonly onRemove: () => void;
  readonly onClose: () => void;
}) {
  const translate = useTranslate();
  const { facts, scope } = props;
  const [form, setForm] = useState<HTMLFormElement>();
  const top = usePopoverTop(form, props.place.top, props.ring, [facts.astro !== undefined, scope.astroVersion]);
  const astro = facts.astro;
  const escape = (event: React.KeyboardEvent): void => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      props.onClose();
    }
  };
  return (
    <form
      className="html-image-popover"
      ref={(element) => setForm(element ?? undefined)}
      style={{ top, left: props.place.left }}
      aria-label={translate('ui.htmlImage.settings')}
      onKeyDown={escape}
      onSubmit={(event) => {
        event.preventDefault();
        props.onClose();
      }}
    >
      <div className="html-image-popover-head">
        <span className="html-image-popover-title">{translate('ui.htmlImage.settings')}</span>
        <button
          type="button"
          className="html-tool"
          data-tooltip={translate('ui.htmlImage.replace')}
          aria-label={translate('ui.htmlImage.replace')}
          onClick={props.onReplace}
        >
          <ReplaceIcon size={13} />
        </button>
        <button
          type="button"
          className="html-tool"
          data-tooltip={translate('ui.htmlImage.remove')}
          aria-label={translate('ui.htmlImage.remove')}
          onClick={props.onRemove}
        >
          <TrashIcon size={13} />
        </button>
      </div>
      <TextRow
        label={translate('ui.htmlImage.alt')}
        placeholder={translate('ui.htmlImage.altPlaceholder')}
        value={facts.alt}
        charsMax={RICH_IMAGE_LIMITS.altCharsMax}
        autoFocus={facts.alt === ''}
        onChange={(alt) => props.onChange({ alt })}
      />
      {scope.markdown && astro === undefined && (
        <TextRow
          label={translate('ui.htmlImage.title')}
          placeholder={translate('ui.htmlImage.titlePlaceholder')}
          value={facts.title}
          charsMax={IMAGE_EDIT_LIMITS.textCharsMax}
          onChange={(title) => props.onChange({ title })}
        />
      )}
      {scope.markdown && (
        <TextRow
          label={translate('ui.htmlImage.link')}
          placeholder={translate('ui.htmlImage.linkPlaceholder')}
          value={facts.href}
          charsMax={IMAGE_EDIT_LIMITS.textCharsMax}
          onChange={(href) => props.onChange({ href })}
        />
      )}
      {scope.markdown && (
        <TextRow
          label={translate('ui.htmlImage.caption')}
          placeholder={translate('ui.htmlImage.captionPlaceholder')}
          value={facts.caption}
          charsMax={IMAGE_EDIT_LIMITS.textCharsMax}
          onChange={(caption) => props.onChange({ caption })}
        />
      )}
      {scope.mdx && (
        <div className="html-image-row html-image-switch" data-tooltip={translate('ui.htmlImage.optimizedHelp')}>
          <span className="html-image-label">{translate('ui.htmlImage.optimized')}</span>
          <Switch
            label={translate('ui.htmlImage.optimized')}
            checked={astro !== undefined}
            onToggle={() => props.onChange({ astro: astro === undefined ? [] : 'markdown' })}
          />
        </div>
      )}
      {scope.mdx && astro !== undefined && <AstroSettings props={astro} version={scope.astroVersion} onChange={(next) => props.onChange({ astro: next })} />}
    </form>
  );
}

// Where the popover's top goes, in the field's own coordinates: under the image while it fits inside the field and
// the window, else above the image, else as low as it can sit and still be whole. Measured after each draw, since the
// Optimized image settings change its height.
const GAP_PX = 8;
function usePopoverTop(
  element: HTMLFormElement | undefined,
  below: number,
  ring: { readonly top: number; readonly height: number },
  changes: readonly unknown[],
): number {
  const [top, setTop] = useState(below);
  useLayoutEffect(() => {
    const field = element?.offsetParent;
    if (element === undefined || !(field instanceof HTMLElement)) {
      return;
    }
    const height = element.offsetHeight;
    const fieldBox = field.getBoundingClientRect();
    // The room is the field's own height, cut where the window ends.
    const room = Math.min(field.clientHeight, window.innerHeight - fieldBox.top) - GAP_PX;
    const above = ring.top - height - GAP_PX;
    let next = below;
    if (below + height > room) {
      next = above >= Math.max(GAP_PX, -fieldBox.top + GAP_PX) ? above : Math.max(GAP_PX, room - height);
    }
    setTop(next);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `changes` lists what changes the popover's height
  }, [element, below, ring.top, ring.height, ...changes]);
  return top;
}

// The `<Image />` settings this Astro supports, two to a row where they pair (width and height).
function AstroSettings(props: {
  readonly props: readonly AstroImageProp[];
  readonly version: string | undefined;
  readonly onChange: (next: readonly AstroImageProp[]) => void;
}) {
  const translate = useTranslate();
  const settings = supportedSettings(props.version);
  const set = (name: AstroImageSetting, value: string | undefined): void => props.onChange(withSetting(props.props, name, value));
  const choice = (name: AstroImageSetting, labels: Readonly<Record<string, MessageKey>>): ReactNode => (
    <div className="html-image-row" key={name}>
      <span className="html-image-label">{translate(SETTING_LABELS[name])}</span>
      <Dropdown
        className="html-image-input"
        ariaLabel={translate(SETTING_LABELS[name])}
        value={settingValue(props.props, name) ?? ''}
        livePreview={false}
        options={[
          { value: '', label: translate('ui.htmlImage.default') },
          ...Object.entries(labels).map(([value, label]) => ({ value, label: translate(label) })),
        ]}
        onChange={(value) => set(name, value)}
      />
    </div>
  );
  const rows: ReactNode[] = [];
  if (settings.includes('width')) {
    rows.push(
      <div className="html-image-row" key="size">
        <span className="html-image-label">{translate('ui.htmlImage.size')}</span>
        <span className="html-image-pair">
          <SizeInput
            name="width"
            label={translate('ui.htmlImage.width')}
            value={settingValue(props.props, 'width') ?? ''}
            onChange={(value) => set('width', value)}
          />
          <span className="html-image-times" aria-hidden="true">
            ×
          </span>
          <SizeInput
            name="height"
            label={translate('ui.htmlImage.height')}
            value={settingValue(props.props, 'height') ?? ''}
            onChange={(value) => set('height', value)}
          />
        </span>
      </div>,
    );
  }
  if (settings.includes('layout')) {
    rows.push(choice('layout', LAYOUT_LABELS));
  }
  if (settings.includes('fit')) {
    rows.push(choice('fit', FIT_LABELS));
  }
  if (settings.includes('position')) {
    rows.push(
      <TextRow
        key="position"
        label={translate('ui.htmlImage.position')}
        placeholder={translate('ui.htmlImage.positionPlaceholder')}
        value={settingValue(props.props, 'position') ?? ''}
        charsMax={IMAGE_EDIT_LIMITS.textCharsMax}
        onChange={(value) => set('position', value)}
      />,
    );
  }
  if (settings.includes('loading')) {
    rows.push(choice('loading', LOADING_LABELS));
  }
  if (settings.includes('priority')) {
    const on = settingValue(props.props, 'priority') === 'true';
    rows.push(
      <div className="html-image-row html-image-switch" key="priority" data-tooltip={translate('ui.htmlImage.priorityHelp')}>
        <span className="html-image-label">{translate('ui.htmlImage.priority')}</span>
        <Switch label={translate('ui.htmlImage.priority')} checked={on} onToggle={() => set('priority', on ? undefined : 'true')} />
      </div>,
    );
  }
  if (settings.includes('class')) {
    rows.push(
      <TextRow
        key="class"
        label={translate('ui.htmlImage.class')}
        placeholder=""
        value={settingValue(props.props, 'class') ?? ''}
        charsMax={IMAGE_EDIT_LIMITS.textCharsMax}
        onChange={(value) => set('class', value)}
      />,
    );
  }
  return <div className="html-image-settings">{rows}</div>;
}

function TextRow(props: {
  readonly label: string;
  readonly placeholder: string;
  readonly value: string;
  readonly charsMax: number;
  readonly autoFocus?: boolean;
  readonly onChange: (value: string) => void;
}) {
  return (
    <label className="html-image-row">
      <span className="html-image-label">{props.label}</span>
      <input
        className="html-image-input"
        value={props.value}
        placeholder={props.placeholder}
        maxLength={props.charsMax}
        autoFocus={props.autoFocus === true}
        spellCheck={false}
        onChange={(event) => props.onChange(event.target.value)}
      />
    </label>
  );
}

function SizeInput(props: { readonly name: string; readonly label: string; readonly value: string; readonly onChange: (value: string) => void }) {
  return (
    <input
      className="html-image-input html-image-size"
      name={props.name}
      aria-label={props.label}
      data-tooltip={props.label}
      inputMode="numeric"
      placeholder={props.label}
      value={props.value}
      maxLength={6}
      onChange={(event) => props.onChange(event.target.value.replace(/[^\d]/g, ''))}
    />
  );
}
