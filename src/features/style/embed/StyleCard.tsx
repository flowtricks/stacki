// The style card: its head, the context and source pickers, the sections in
// order with the control each draws, and the rows no section claims
// (EmbedEditor.tsx).

import { useTranslate } from '../../../lib/i18n/useTranslate';
import { useCallback, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import Select from '../components/Select';
import type { SelectOption, SelectTag } from '../components/selectTypes';
import { centralIcon } from '../../../ui/central/CentralIcon';
import { homeRoundDoor as centralHomeRoundDoor, link as centralLink } from '../../../ui/central/centralGeometry';
import { FilterIcon, GearIcon, PinIcon, UnlinkIcon } from '../../../ui/Icons';
import { useHoverTip } from '../components/CssPropertyTip';
import { useProjectBreakpoints } from '../../../ipc/useProjectBreakpoints';
import { breakpointLabel } from '../../../lib/breakpointLabel';
import { iconFor } from '../../../../shared/properties/breakpointIcon';
import { WidthIcon, deviceIcon } from './breakpointIcons';
import { canvasTriggerIcon, describeCondition } from './contextRows';
import { useCanvasDevice, useCanvasWidthPx } from './contextFollow';
import { groupContexts } from './contextGroups';
import { getHost } from '../model/host';
import { SelectorScopeContext } from '../model/selectorScope';
import type { StyleContext } from '../model/resolved';
import ElementTokenPicker from '../ElementTokenPicker';
import SizeSection from '../SizeSection';
import SpacingSection, { SpacingCenterButton } from '../SpacingSection';
import BordersSection from '../BordersSection';
import BackgroundSection from '../BackgroundSection';
import PositionSection from '../PositionSection';
import TypographySection from '../TypographySection';
import FlexChildSection from '../FlexChildSection';
import EffectsSection from '../EffectsSection';
import { groupProps } from '../model/sections';
import { type ResolvedProp, type ResolvedStyle } from '../model/resolved';
import { assert } from '../../../../shared/core/assert';
import { queryKey } from '../model/css';
import { PencilIcon, EmbedIcon, CreateStyleTagIcon, ComponentIcon, breakpointIcon } from './EditorBasics';
import { AddPropertyRow, useSectionVisibility } from './AddProperty';
import {
  SectionBlock,
  ProvenancePopover,
  ResolvedRow,
  DisplayRow,
  LAYOUT_CONTROL_PROPS,
  EFFECTS_CONTROL_PROPS,
  TYPOGRAPHY_CONTROL_PROPS,
} from './ResolvedRows';
import { ALIGN_PROPS, GRID_CONTROL_PROPS, LayoutModeSections, type SourceOption } from './LayoutRows';
import { SelectorPicker, ADD_QUERY, PlusIcon } from './SelectorPicker';
import { useOptimisticEdits } from './useOptimisticEdits';
import { PreviewPropContext } from '../connectFieldHelpers';
import { AddQueryForm, EditQueryForm, CssCodeSection, type StyleCardProps } from './QueryForms';
import type { SourcePinView } from './usePinnedSource';

export function StyleCard(card: StyleCardProps) {
  const { resolved, busy, activeSelector, onSelectSelector } = card;
  const provenance = useProvenance();
  const [visibleSelectors, rememberVisibleSelectors] = useVisibleSelectors();
  const shown = provenance.shown;
  const provenanceResolved = shown ? resolved.props.get(shown.prop) : undefined;

  return (
    <div className="embed-editor_rule u-surface-surface">
      <StyleCardHead card={card} onVisibleSelectorsChange={rememberVisibleSelectors} />
      {/* No note under the card: the chips and the CSS code already say what is being edited. */}

      <CssCodeSection
        model={card.model}
        activeSelector={activeSelector}
        visibleSelectors={visibleSelectors}
        editableRule={resolved.selectedRule ?? undefined}
        busy={busy}
        open={card.cssCodeOpen}
        onToggle={card.onToggleCssCode}
        onSave={card.onSaveCssRule}
        inlineCode={card.inlineCode}
      />

      {/* A style attribute the panel can only show (inlineCode `readonly`) keeps its
        controls in view, disabled: a fieldset disables every control inside it, and
        hovering them says why, since the CSS code section may be closed. */}
      <fieldset
        className="embed-editor_controls"
        disabled={card.inlineCode?.kind === 'readonly'}
        data-tooltip={card.inlineCode?.kind === 'readonly' ? card.inlineCode.reason : undefined}
      >
        {/* Every field's picker previews through this, on the canvas alone: a hover is never a write. */}
        <PreviewPropContext.Provider value={card.previewProp}>
          <StyleSections card={card} openProvenance={provenance.openProvenance} />
          <div className="embed-editor_rule-foot">
            <AddPropertyRow busy={busy} onAdd={card.onAdd} />
          </div>
        </PreviewPropContext.Provider>
      </fieldset>

      {shown && provenanceResolved !== undefined ? (
        <ProvenancePopover
          prop={shown.prop}
          anchor={shown.rect}
          resolved={provenanceResolved}
          onClose={provenance.closeProvenance}
          onAnchorReclick={provenance.suppressProvenanceReopen}
          onSelectSelector={onSelectSelector}
        />
      ) : undefined}
    </div>
  );
}

// The open provenance popover: which prop + the clicked label's rect (so the popover
// anchors to the bottom of that label, not a fixed corner of the card).
export function useProvenance() {
  const [shown, setShown] = useState<{ prop: string; rect: DOMRect } | undefined>(undefined);
  // When the popover is closed by pressing its own trigger label again, that
  // label's click must not re-open it — this holds that prop so openProvenance
  // skips the reopen once (toggle).
  const suppressProvenance = useRef<string | undefined>(undefined);
  const openProvenance = useCallback((prop: string, rect: DOMRect) => {
    if (suppressProvenance.current === prop) {
      suppressProvenance.current = undefined;
      return;
    }
    suppressProvenance.current = undefined;
    setShown({ prop, rect });
  }, []);
  const closeProvenance = useCallback(() => setShown(undefined), []);
  const suppressProvenanceReopen = useCallback((prop: string) => {
    suppressProvenance.current = prop;
  }, []);
  return { shown, openProvenance, closeProvenance, suppressProvenanceReopen };
}

// The selectors the well is showing, kept as the same array while they don't change.
export function useVisibleSelectors() {
  const [visibleSelectors, setVisibleSelectors] = useState<readonly string[]>([]);
  const rememberVisibleSelectors = useCallback((next: readonly string[]) => {
    setVisibleSelectors((previous) => {
      const same = next.length === previous.length && next.every((selector, index) => selector === previous[index]);
      return same ? previous : [...next];
    });
  }, []);
  return [visibleSelectors, rememberVisibleSelectors] as const;
}

// The card's sticky head: the query/context selector (with its add / rename forms),
// the element's identity, the selector well, and where edits go.
export function StyleCardHead({ card, onVisibleSelectorsChange }: { card: StyleCardProps; onVisibleSelectorsChange: (selectors: readonly string[]) => void }) {
  const translate = useTranslate();
  const { snapshot, activeSelector, busy } = card;
  // Whether the "Add query" form is open (below the context dropdown).
  const [addingQuery, setAddingQuery] = useState(false);
  // The query being renamed, if any — same slot as the add form, one at a time.
  const [editingQuery, setEditingQuery] = useState<string | undefined>(undefined);
  return (
    // The query/context selector leads the panel (and sticks to the top on scroll);
    // its "Add query" option opens the form right below it.
    <div className="embed-editor_head">
      <div className="embed-editor_switchers">
        {/* Always shown (even with only "Base") for a stable panel layout. The last
          option opens a form to add a custom query to the current selector. */}
        {card.contexts.length > 0 ? (
          <ContextSwitcher
            card={card}
            onAddQuery={() => {
              setEditingQuery(undefined);
              setAddingQuery(true);
            }}
            onEditQuery={(query) => {
              setAddingQuery(false);
              setEditingQuery(query);
            }}
          />
        ) : undefined}
      </div>
      <QueryForms card={card} addingQuery={addingQuery} editingQuery={editingQuery} setAddingQuery={setAddingQuery} setEditingQuery={setEditingQuery} />
      <div className="embed-editor_selector">
        <div className="embed-editor_selector-box">
          {snapshot ? (
            <ElementTokenPicker snapshot={snapshot} />
          ) : (
            <div className="embed-editor_element-id is-empty">{translate('styleModel.embed.card.noElement')}</div>
          )}
          {/* Right-aligned slot the save indicator portals into — sits on the
            `div.test` row (see SaveIndicator). */}
          <span id="embed-editor_save-slot" className="embed-editor_selector-save" />
        </div>
      </div>

      {/* Every selector that styles this element — click to edit it (like a combo
        class); the input adds a new one (native for a class[:state], embed for a
        complex selector). Replaces the old None/Hover/Focus/Active switch. */}
      <SelectorPicker
        selectors={card.selectors}
        suggestions={card.suggestions}
        activeSelector={activeSelector}
        activePicked={card.activePicked}
        busy={busy}
        loading={card.resolving}
        settled={card.selectionSettled}
        onSelect={card.onSelectActive}
        onDeselect={card.onDeselect}
        onAdd={card.onAddSelector}
        onVisibleSelectorsChange={onVisibleSelectorsChange}
        inline={card.inline}
      />
      <SourcePickerRow card={card} />
    </div>
  );
}

// The style-context dropdown: Base pinned on top, then the queries grouped by where they
// are written (contextGroups.ts), each group named once by its stylesheet chip and wrapper
// selector, then "Add query" pinned at the foot. Each query row can carry a pencil to
// rename it. The closed trigger still names the picked query's source and wrapper.
export function ContextSwitcher({ card, onAddQuery, onEditQuery }: { card: StyleCardProps; onAddQuery: () => void; onEditQuery: (query: string) => void }) {
  const translate = useTranslate();
  const { contexts, contextInfos, queryUses } = card;
  // Each group names the stylesheet its blocks are written in, in the words and icon
  // "Add custom styles in" uses for that stylesheet, so the two read alike.
  const sourceByKey = new Map(card.sourceOptions.filter((option) => option.heading !== true).map((option) => [option.value, option]));
  const tagFor = (sourceKey: string | undefined): SelectTag | undefined => {
    const source = sourceKey === undefined ? undefined : sourceByKey.get(sourceKey);
    if (source === undefined) {
      return undefined;
    }
    return {
      label: source.triggerLabel ?? source.label,
      icon: source.fromComponent ? <ComponentIcon /> : <EmbedIcon />,
      tone: source.fromComponent ? 'component' : 'embed',
    };
  };
  const { resolved } = useProjectBreakpoints(getHost().projectPath);
  const canvas = { device: useCanvasDevice(), widthPx: useCanvasWidthPx() };
  const optionFor = (styleContext: StyleContext, placement: 'base' | 'section' | 'other'): SelectOption<string> => {
    // Editable when this stylesheet is where the query is written. A row can be here
    // for a query held in some other file (or for a native breakpoint, which is no
    // at-rule at all) — nothing to rename there, so no pencil. A nested chain's own
    // query is its last link; the ones before it are rows of their own.
    const query = (styleContext.embedAtContext || '').split(' › ').pop() || '';
    // The pencil renames in the stylesheet the panel writes into, so it is offered
    // only on rows written there (or typed, and so in no stylesheet yet).
    const inSourceDocument = styleContext.source === undefined || styleContext.source === card.sourceValue;
    const uses = inSourceDocument ? (queryUses.get(queryKey(query)) ?? 0) : 0;
    const info = contextInfos.find((entry) => entry.key === styleContext.key);
    const tag = tagFor(styleContext.source);
    const condition = placement === 'base' || query === '' ? undefined : describeCondition(styleContext.embedAtContext ?? '', resolved);
    const width = condition?.kind === 'width' ? condition : undefined;
    // A width query reads as its project breakpoint (`Laptop`, then the muted `< 64rem`), or as
    // the bare condition; the raw query stays in the tooltip. Anything else keeps its raw text.
    const label = width === undefined ? styleContext.label : width.breakpoint === undefined ? width.condition : breakpointLabel(width.breakpoint, translate);
    const icon =
      placement === 'base' ? (
        <BaseContextIcon />
      ) : width === undefined ? (
        (breakpointIcon(styleContext.breakpoint ?? undefined) ?? <FilterIcon />)
      ) : width.breakpoint === undefined ? (
        <WidthIcon />
      ) : (
        deviceIcon(iconFor(width.breakpoint, resolved))
      );
    // The closed trigger wears the canvas's device while this query holds on the canvas, so it agrees with the toolbar (contextRows.ts).
    const canvasKind = placement === 'base' ? undefined : canvasTriggerIcon(styleContext.embedAtContext ?? '', canvas, resolved);
    const prefix = placement === 'base' ? undefined : (info?.wrapper ?? (placement === 'other' ? tag?.label : undefined));
    return {
      value: styleContext.key,
      label,
      // The list names the breakpoint and mutes its condition; the closed trigger shows the official icon and the condition alone.
      ...(width?.breakpoint === undefined ? {} : { detail: width.condition, triggerLabel: width.condition }),
      ...(placement === 'base' ? {} : { title: query }),
      // The closed trigger names where the query is written, on its one line.
      ...(prefix === undefined ? {} : { triggerPrefix: prefix }),
      // The selectors written inside a query that is not about width go under it, as they sit in the code.
      ...(placement === 'other' && info?.querySelectors !== undefined ? { subline: info.querySelectors } : {}),
      ...(icon === undefined ? {} : { icon }),
      ...(canvasKind === undefined ? {} : { triggerIcon: deviceIcon(canvasKind) }),
      // The closed trigger always carries the Follow canvas size toggle, so it turns on and off without opening the list.
      ...(card.contextFollow === undefined ? {} : { triggerMark: <FollowPin follow={card.contextFollow} /> }),
      marked: info?.hasStyles ?? false,
      ...(uses > 0
        ? {
            action: {
              icon: <PencilIcon />,
              label: translate('styleModel.embed.card.editQuery', { query }),
              onSelect: () => onEditQuery(query),
            },
          }
        : {}),
    };
  };
  const wrapperOf = (styleContext: StyleContext): string | undefined => contextInfos.find((entry) => entry.key === styleContext.key)?.wrapper;
  const options: SelectOption<string>[] = [];
  let otherRows: SelectOption<string>[] = [];
  for (const group of groupContexts(
    contexts.map((context) => ({ context, wrapper: wrapperOf(context) })),
    resolved,
  )) {
    switch (group.kind) {
      case 'base':
        options.push(optionFor(group.item.context, 'base'));
        break;
      case 'loose':
        options.push(optionFor(group.item.context, 'section'));
        break;
      case 'group': {
        const tag = tagFor(group.key.source);
        // Named by its wrapper selector beside the stylesheet chip; a group with no
        // wrapper is named by the stylesheet alone. A flat label, not a card.
        const label = group.key.wrapper ?? tag?.label ?? group.key.source ?? '';
        options.push({
          value: `${GROUP_HEADING_PREFIX}${group.key.source ?? ''}\u0000${group.key.wrapper ?? ''}`,
          label,
          heading: true,
          // A header is a label, never an option: no icon of its own. A component or file chip beside its selector, or the file's path alone.
          ...(group.key.wrapper === undefined || tag === undefined ? {} : { tag }),
        });
        for (const item of group.items) {
          options.push(optionFor(item.context, 'section'));
        }
        break;
      }
      case 'other':
        otherRows = group.items.map((item) => optionFor(item.context, 'other'));
        break;
      default: {
        const exhaustive: never = group;
        return exhaustive;
      }
    }
  }
  // The queries that are not about width close the list as one plain section, labelled Other.
  if (otherRows.length > 0) {
    options.push({ value: OTHER_HEADING, label: translate('styleModel.embed.card.other'), heading: true }, ...otherRows);
  }
  return (
    <Select
      className={card.context === '' ? 'embed-editor_context-select' : 'embed-editor_context-select is-query'}
      value={card.context}
      options={[...options, { value: ADD_QUERY, label: translate('styleModel.embed.card.addQuery'), icon: <PlusIcon />, footer: true }]}
      onChange={(next) => {
        if (next === ADD_QUERY) {
          onAddQuery();
        } else {
          card.onContext(next);
        }
      }}
      ariaLabel={translate('styleModel.embed.card.context')}
    />
  );
}

// The Other section label's value: never a context key nor ADD_QUERY.
const OTHER_HEADING = '\u0000other';

// The Follow canvas size toggle on the closed trigger, the only control for it (the list has no row for it):
// a linked chain on a filled accent chip while the target follows the canvas width, an unlinked, muted
// one while it is held. Always shown, so it turns on and off without opening the list; the "0" key does
// the same (model/appKeys.ts). A span, not a button: it sits inside the trigger's own button. Its tooltip is
// the app's own, after the usual hover rest, and names the action and the key.
function FollowPin({ follow }: { follow: NonNullable<StyleCardProps['contextFollow']> }) {
  const translate = useTranslate();
  const tipText = translate(follow.following ? 'styleModel.embed.card.followCanvasHold' : 'styleModel.embed.card.followCanvasFollow');
  const { ref, hoverProps, hide, tip } = useHoverTip<HTMLSpanElement>(tipText);
  return (
    <>
      <span
        ref={ref}
        {...hoverProps}
        role="button"
        tabIndex={-1}
        className={follow.following ? 'u-select-pin is-on' : 'u-select-pin'}
        aria-label={translate('styleModel.embed.card.followCanvas')}
        aria-pressed={follow.following}
        onPointerDown={(event) => event.stopPropagation()}
        onClick={(event) => {
          event.stopPropagation();
          hide();
          if (follow.following) {
            follow.onHold();
          } else {
            follow.onFollow();
          }
        }}
      >
        {follow.following ? <FollowLinkIcon /> : <UnlinkIcon />}
      </span>
      {tip}
    </>
  );
}

// Following is a link to the canvas width (Central chain link, Figma 5473:1103; its broken pair, 5475:1102, is held).
const FollowLinkIcon = centralIcon(centralLink);

// A group heading's value: never a context key ('' or an `@…`/`bp:…` string) nor ADD_QUERY.
const GROUP_HEADING_PREFIX = '\u0000group:';

// Base is the layer no query overrides: a house, where the queries carry device glyphs.
const BaseContextIcon = centralIcon(centralHomeRoundDoor);

// The add-query and rename-query forms, one at a time, below the context dropdown.
export function QueryForms({
  card,
  addingQuery,
  editingQuery,
  setAddingQuery,
  setEditingQuery,
}: {
  card: StyleCardProps;
  addingQuery: boolean;
  editingQuery: string | undefined;
  setAddingQuery: (adding: boolean) => void;
  setEditingQuery: (query: string | undefined) => void;
}) {
  return (
    <>
      {addingQuery ? (
        <AddQueryForm
          canNest={card.activeSelector.length > 0}
          contexts={card.contexts}
          onCancel={() => setAddingQuery(false)}
          onExisting={(key) => {
            setAddingQuery(false);
            card.onContext(key);
          }}
          onAdd={(query, mode) => {
            setAddingQuery(false);
            card.onAddQuery(query, mode);
          }}
        />
      ) : undefined}
      {editingQuery ? (
        <EditQueryForm
          query={editingQuery}
          uses={card.queryUses.get(queryKey(editingQuery)) ?? 0}
          sourceLabel={card.sourceLabel}
          suggestions={card.querySuggestions}
          onCancel={() => setEditingQuery(undefined)}
          onRename={(from, to) => {
            setEditingQuery(undefined);
            card.onRenameQuery(from, to);
          }}
        />
      ) : undefined}
    </>
  );
}

// Where edits go, as a compact text link: the Webflow class style or a specific embed
// (page embeds listed in cascade order). Sits under the selector input, mirroring the
// reference layout.
export function SourcePickerRow({ card }: { card: StyleCardProps }) {
  const translate = useTranslate();
  return (
    <div className="embed-editor_selector-head">
      <div className="embed-editor_source-picker">
        <span className="embed-editor_source-prefix">{translate('styleModel.embed.card.addIn')}</span>
        {/* Always rendered so it's openable while embeds are still fetching — it
          lists whatever's loaded so far (Webflow + page embeds); component
          embeds fill in as they arrive, flagged by the spinner beside it. */}
        <Select
          variant="link"
          searchable
          searchPlaceholder={translate('styleModel.embed.card.searchEmbeds')}
          className="embed-editor_source-link"
          value={card.sourceValue}
          options={sourceOptionsWithDefaults(card.sourceOptions, translate('styleModel.embed.card.styleTagDefaults'), card.sourcePin, translate)}
          onChange={(next) => {
            const openSettings = getHost().openStyleTagSettings;
            if (next === STYLE_TAG_DEFAULTS && openSettings !== undefined) {
              openSettings();
            } else {
              card.onSourceChange(next);
            }
          }}
          ariaLabel={translate('styleModel.embed.card.source')}
        />
        {card.sourcePin === undefined ? undefined : <SourcePinButton card={card} sourcePin={card.sourcePin} />}
        {card.loading ? (
          <span
            className="embed-editor_source-loading"
            data-tooltip={translate('styleModel.embed.card.fetching')}
            aria-label={translate('styleModel.embed.card.fetching')}
            aria-live="polite"
          >
            <svg className="embed-editor_source-spinner" viewBox="0 0 16 16" aria-hidden="true">
              <circle cx="8" cy="8" r="6" />
            </svg>
          </span>
        ) : undefined}
      </div>
      {card.pending ? (
        <span className="embed-editor_unsaved" data-tooltip={translate('styleModel.embed.card.unsavedTip')}>
          {translate('styleModel.embed.card.unsaved')}
        </span>
      ) : undefined}
    </div>
  );
}

// The value of the footer row that opens the project's new-tag settings: never a source key, which
// is a file path or `node:` key, nor the virtual Create <style> entry.
const STYLE_TAG_DEFAULTS = '\u0000style-tag-defaults';

// The sources, and last, pinned below them, "New style locations…": where what a new `<style>` holds
// is set (Settings → New style locations). Only where the host has those settings (Desktop); Studio has none.
function sourceOptionsWithDefaults(
  options: readonly SourceOption[],
  label: string,
  sourcePin: SourcePinView | undefined,
  translate: ReturnType<typeof useTranslate>,
): SelectOption<string>[] {
  const rows: SelectOption<string>[] = options.map((option) => withRowPin(sourceSelectOption(option), option, sourcePin, translate));
  if (getHost().openStyleTagSettings === undefined) {
    return rows;
  }
  return [...rows, { value: STYLE_TAG_DEFAULTS, label, icon: <GearIcon />, footer: true }];
}

// Every location row that names a real place (a stylesheet, a component's styles, a `<style>` tag)
// carries a pin; a heading and the virtual "Create <style>" entry have nothing to pin yet.
function withRowPin(
  row: SelectOption<string>,
  option: SourceOption,
  sourcePin: SourcePinView | undefined,
  translate: ReturnType<typeof useTranslate>,
): SelectOption<string> {
  if (sourcePin === undefined || option.heading === true || option.create === true || !sourcePin.canPin(option.value)) {
    return row;
  }
  const location = option.triggerLabel ?? option.label;
  const pinned = sourcePin.isPinned(option.value);
  return {
    ...row,
    pin: {
      pinned,
      label: translate(pinned ? 'styleModel.embed.card.unpinNamed' : 'styleModel.embed.card.pinNamed', { location }),
      tip: translate(pinned ? 'styleModel.embed.card.unpinRowTip' : 'styleModel.embed.card.pinRowTip'),
      onToggle: () => sourcePin.togglePin(option.value, location),
    },
  };
}

// The pin beside the location button while a location is pinned: filled while writes go there,
// outlined and dimmed where this selection cannot take it (and the automatic choice is used), with
// the app's tooltip saying which. One press unpins. A real button, so Tab reaches it.
function SourcePinButton({ card, sourcePin }: { readonly card: StyleCardProps; readonly sourcePin: SourcePinView }) {
  const translate = useTranslate();
  const status = sourcePin.status;
  if (status.kind === 'none') {
    return undefined;
  }
  const current = card.sourceOptions.find((option) => option.value === card.sourceValue);
  const writingTo = current === undefined ? card.sourceValue : (current.triggerLabel ?? current.label);
  const tip =
    status.kind === 'applies'
      ? translate('styleModel.embed.card.pinnedTip', { location: status.label })
      : status.reason === 'query-elsewhere'
        ? translate('styleModel.embed.card.pinQueryElsewhereTip', { location: status.label, current: writingTo })
        : translate('styleModel.embed.card.pinUnreachableTip', { location: status.label, current: writingTo });
  return (
    <button
      type="button"
      className={status.kind === 'applies' ? 'embed-editor_source-pin is-pinned' : 'embed-editor_source-pin is-not-here'}
      data-tooltip={tip}
      aria-label={translate('styleModel.embed.card.unpinNamed', { location: status.label })}
      onClick={sourcePin.unpin}
    >
      <PinIcon />
    </button>
  );
}

// A source as a dropdown option. Trigger tag: component embeds show the component icon
// in green, page-level embeds the embed icon in blue.
export function sourceSelectOption(option: SourceOption) {
  return {
    value: option.value,
    label: option.label,
    marked: option.heading ? false : (option.marked ?? false),
    ...(option.heading === undefined ? {} : { heading: option.heading }),
    ...(option.indent === undefined ? {} : { indent: option.indent }),
    ...(option.triggerLabel === undefined ? {} : { triggerLabel: option.triggerLabel }),
    icon: option.heading ? <ComponentIcon /> : option.create ? <CreateStyleTagIcon /> : <EmbedIcon />,
    triggerIcon: option.fromComponent ? <ComponentIcon /> : option.create ? <CreateStyleTagIcon /> : <EmbedIcon />,
    tone: option.fromComponent ? ('component' as const) : ('embed' as const),
  };
}

// What every section's controls are handed.
export type SectionCard = Pick<StyleCardProps, 'busy' | 'resolving' | 'liveSetProp' | 'onSelectSelector' | 'activeSelector'> & {
  read: (prop: string) => ResolvedProp | undefined;
  setProp: (prop: string, value: string, important: boolean) => void;
  clearProp: (prop: string | string[]) => void;
  onProvenance: (prop: string, anchor: DOMRect) => void;
};

// The property sections, each collapsible (Shift-click applies to all).
export function StyleSections({ card, openProvenance }: { card: StyleCardProps; openProvenance: (prop: string, anchor: DOMRect) => void }) {
  const translate = useTranslate();
  const { resolved } = card;
  // Always show Layout + Size so the panel is consistent across elements, not
  // only those that already set a property in that section.
  const groups = groupProps([...resolved.props.keys()], SECTION_ORDER);
  const sectionIds = groups.map((group) => group.def.id);
  const [closedSectionIds, toggleSection] = useSectionVisibility();
  // One place for every section: a committed or cleared property reads as the edit made it until its save settles.
  const { read, setProp, clearProp } = useOptimisticEdits(resolved.props, { setProp: card.setProp, clearProp: card.clearProp, selector: card.activeSelector });
  // Read during render: a switch re-renders the card (the scan resets), and the host holds it.
  // With its document: the same node path in another file is another element.
  const elementKey = `${getHost().openFilePath ?? ''}\u0000${getHost().selectedId ?? ''}`;
  const section: SectionCard = {
    read,
    busy: card.busy,
    resolving: card.resolving,
    setProp,
    clearProp,
    liveSetProp: card.liveSetProp,
    onProvenance: openProvenance,
    onSelectSelector: card.onSelectSelector,
    activeSelector: card.activeSelector,
  };
  return (
    <SelectorScopeContext.Provider value={`${elementKey}\u0000${card.activeSelector}`}>
      <div className="embed-editor_decls">
        {groups.map((group) => (
          <SectionBlock
            key={group.def.id}
            label={translate(group.def.labelKey)}
            open={!closedSectionIds.has(group.def.id)}
            onToggle={(event) => {
              const open = !closedSectionIds.has(group.def.id);
              toggleSection({
                id: group.def.id,
                ids: sectionIds,
                next: open ? 'closed' : 'open',
                scope: event.shiftKey ? 'all' : 'one',
              });
            }}
            // A dot whenever anything in the section reaches the element, and
            // blue once the picked selector is one of the things setting it —
            // `source === 'selected'` is the same test every property label in
            // here makes.
            mark={group.props.some((prop) => read(prop)?.source === 'selected') ? 'own' : group.props.length ? 'other' : undefined}
            headerAction={group.def.id === 'spacing' ? <SpacingCenterButton read={read} busy={card.busy} setProp={setProp} clearProp={clearProp} /> : undefined}
          >
            <HeldBody hold={card.selectionAwaiting}>
              {SECTION_CONTROLS[group.def.id]?.(section)}
              <FallThroughRows props={fallThroughProps(group.def.id, group.props)} resolved={resolved} section={section} />
            </HeldBody>
          </SectionBlock>
        ))}
      </div>
    </SelectorScopeContext.Provider>
  );
}

// A section's body, held while the selected element has no settled answer. Drawn from the source alone it would
// be the plain defaults that the answer then replaces (a variable's chip flipping to a dropdown and back), and
// a placeholder in their place was the grey skeleton a switch showed for up to 1.5 s. So the body the section
// last drew from an answer stays on screen, the same element as before so React leaves it alone, and cannot be
// pressed: it belongs to the element the person just left. It lasts until the canvas's answer lands.
// The wrapper is always there (`display: contents`) so a hold starting or ending never remounts what is inside.
function HeldBody({ hold, children }: { readonly hold: boolean; readonly children: ReactNode }) {
  const last = useRef<ReactNode>(undefined);
  if (!hold || last.current === undefined) {
    last.current = children;
  }
  return (
    <div className={`embed-editor_body${hold ? ' is-held' : ''}`} aria-busy={hold}>
      {last.current}
    </div>
  );
}

export const SECTION_ORDER = ['flex-child', 'layout', 'position', 'spacing', 'size', 'typography', 'backgrounds', 'borders', 'effects', 'other'] as const;

// Each section's dedicated controls, by section id. A section without an entry (the
// custom properties) is only its fall-through rows. The sections whose live writes
// still hand over a dropped preview as null (Typography, and Flex child through its
// props) get it converted to `undefined` here.
export const SECTION_CONTROLS: Readonly<Record<string, (section: SectionCard) => ReactNode>> = {
  'flex-child': (section) => (
    <FlexChildSection
      read={section.read}
      busy={section.busy}
      setProp={section.setProp}
      clearProp={section.clearProp}
      liveSetProp={(prop, value, important) => section.liveSetProp(prop, value ?? undefined, important)}
      onProvenance={section.onProvenance}
      onSelectSelector={section.onSelectSelector}
    />
  ),
  size: (section) => (
    <SizeSection
      read={section.read}
      busy={section.busy}
      setProp={section.setProp}
      clearProp={section.clearProp}
      liveSetProp={section.liveSetProp}
      onProvenance={section.onProvenance}
      onSelectSelector={section.onSelectSelector}
    />
  ),
  position: (section) => (
    <PositionSection
      read={section.read}
      busy={section.busy}
      setProp={section.setProp}
      clearProp={section.clearProp}
      liveSetProp={section.liveSetProp}
      onProvenance={section.onProvenance}
      onSelectSelector={section.onSelectSelector}
    />
  ),
  borders: (section) => (
    <BordersSection
      read={section.read}
      busy={section.busy}
      setProp={section.setProp}
      clearProp={section.clearProp}
      liveSetProp={section.liveSetProp}
      onProvenance={section.onProvenance}
      onSelectSelector={section.onSelectSelector}
    />
  ),
  spacing: (section) => (
    <SpacingSection
      read={section.read}
      busy={section.busy}
      setProp={section.setProp}
      clearProp={section.clearProp}
      liveSetProp={section.liveSetProp}
      onProvenance={section.onProvenance}
      onSelectSelector={section.onSelectSelector}
    />
  ),
  backgrounds: (section) => (
    <BackgroundSection
      read={section.read}
      busy={section.busy}
      setProp={section.setProp}
      clearProp={section.clearProp}
      liveSetProp={section.liveSetProp}
      onProvenance={section.onProvenance}
      onSelectSelector={section.onSelectSelector}
    />
  ),
  // Not keyed, by the selector or by the element: a key remounted the section and closed
  // every popup open in it. The selector changes with no one pressing anything (the default
  // pick settling), and a press can land on the element on screen a moment before the next
  // one is shown (StylePanel's switch hold), so a picker opened then must outlive the switch
  // while its field is still there. What belongs to one selector on one element is scoped to
  // both instead (model/selectorScope.ts), and what a field showed a moment ago is held for
  // its own element only (computedStyle.ts useHighlight).
  typography: (section) => (
    <TypographySection
      read={section.read}
      busy={section.busy}
      setProp={section.setProp}
      clearProp={section.clearProp}
      liveSetProp={(prop, value, important) => section.liveSetProp(prop, value ?? undefined, important)}
      onProvenance={section.onProvenance}
      onSelectSelector={section.onSelectSelector}
    />
  ),
  // Display always shows (defaults to block); Flex / Grid / Inline settings follow in
  // collapsible disclosures that auto-open for the current Display (never hidden).
  // Gap lives inside.
  layout: (section) => (
    <>
      <DisplayRow
        resolved={section.read('display')}
        busy={section.busy}
        setProp={section.setProp}
        clearProp={section.clearProp}
        onProvenance={section.onProvenance}
        onSelectSelector={section.onSelectSelector}
      />
      <LayoutModeSections
        read={section.read}
        busy={section.busy}
        resolving={section.resolving}
        setProp={section.setProp}
        clearProp={section.clearProp}
        liveSetProp={section.liveSetProp}
        onProvenance={section.onProvenance}
        onSelectSelector={section.onSelectSelector}
        activeSelector={section.activeSelector}
      />
    </>
  ),
  effects: (section) => (
    <EffectsSection
      read={section.read}
      busy={section.busy}
      setProp={section.setProp}
      clearProp={section.clearProp}
      liveSetProp={section.liveSetProp}
      onProvenance={section.onProvenance}
      onSelectSelector={section.onSelectSelector}
    />
  ),
};

export function isControlSection(id: string): boolean {
  return SECTION_CONTROLS[id] !== undefined;
}

// The props of a section that its dedicated controls don't own, shown as generic
// rows: typography props without a control (text-transform, font-style, the
// text-decoration shorthand, …); generic layout props (the align + grid props are
// owned by the disclosures, always); effects props without a control
// (transform-origin, perspective, will-change, …). The custom-properties section is
// all rows.
export function fallThroughProps(id: string, props: readonly string[]): readonly string[] {
  switch (id) {
    case 'typography':
      return props.filter((prop) => !TYPOGRAPHY_CONTROL_PROPS.has(prop));
    case 'layout':
      return props.filter((prop) => !LAYOUT_CONTROL_PROPS.has(prop) && !ALIGN_PROPS.has(prop) && !GRID_CONTROL_PROPS.has(prop));
    case 'effects':
      return props.filter((prop) => !EFFECTS_CONTROL_PROPS.has(prop));
    default:
      return isControlSection(id) ? [] : props;
  }
}

// Generic property rows. Every row's name came from `resolved.props.keys()`, so a miss
// is a broken grouping, not an absent property.
export function FallThroughRows({ props, resolved, section }: { props: readonly string[]; resolved: ResolvedStyle; section: SectionCard }) {
  return props.map((prop) => {
    const found = resolved.props.get(prop);
    assert(found !== undefined, `Grouped property ${prop} is resolved`);
    return (
      <ResolvedRow
        key={prop}
        prop={prop}
        resolved={found}
        busy={section.busy}
        setProp={section.setProp}
        clearProp={section.clearProp}
        liveSetProp={section.liveSetProp}
        onProvenance={section.onProvenance}
        onSelectSelector={section.onSelectSelector}
      />
    );
  });
}
