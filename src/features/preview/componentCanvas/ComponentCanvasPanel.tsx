// Frame settings, in the popover over the component canvas (ComponentCanvasFramePopup.tsx): the size, background and
// layout of the box selected on the canvas or in the Navigator (never of the component inside it, whose settings are its
// props). One "Apply to" at the top says which frames an edit reaches (CanvasScopeControl.tsx): All frames, every box
// at the selected one's depth, where it starts, or This frame, the override. Each field's label says where its value
// stands, in the Style panel's colours: blue where it is set at the chosen scope (its menu resets it), orange where it
// comes from a wider one (All frames, seen from This frame) or where frames in scope keep values of their own
// (This-frame values, seen from All frames; an All-frames edit leaves them, the tip counts them and Reset gives them the
// scope's value). Layout arranges what a box holds: a selected group's box lays out the groups of several the scope
// holds, and on the canvas root the whole canvas; a frame holds only its component, drawn as a block, so it offers no
// Layout. Which props get their own frames and the frames' preview values are the Settings panel's
// (src/app/shell/canvasFrameSettings.tsx).
import { useEffect, useState, type ReactNode, type KeyboardEvent } from 'react';
import { assert } from '../../../../shared/core/assert';
import {
  levelArrangement,
  CANVAS_LIMITS,
  canvasRoot,
  type CanvasArrangement,
  frameBackground,
  sharedOverrides,
  resolveFrame,
  scopeHolds,
  settingMixed,
  type FrameLength,
  type SharedSetting,
} from '../../../../shared/properties/componentCanvas';
import { ArrowDownIcon, ArrowRightIcon, RowWrapIcon } from '../../../ui/Icons';
import InfoHint from '../../../ui/InfoHint';
import SegmentedControl from '../../../ui/SegmentedControl';
import { ResetLabel } from '../../../ui/ResetLabel';
import { ComponentFillIcon } from '../../../ui/Icons';
import { useTranslate } from '../../../lib/i18n/useTranslate';
import type { Translator } from '../../../lib/i18n/localeContext';
import ColorSwatch from '../../style/components/ColorSwatch';
import VariableConnect from '../../style/VariableConnect';
import { prettyComponentName } from './frameLabel';
import { boxPlaces, heldBoxes, canvasLevels, groupFrames, layoutTargets, rootLayoutTargets } from './canvasGroups';
import { CanvasSectionHeading, selectedPlace } from './CanvasScopeControl';
import { levelTip } from './frameLabel';
import { boxOverrides, boxSource, resolveBox } from '../../../../shared/properties/canvasBoxSizes';
import { COMPONENT_SCOPE, PROJECT_SCOPE, type CanvasOpen, type ComponentCanvasControl } from './componentCanvasSession';
import './componentCanvas.css';
import { CAPTION_LABEL_FOR } from '../../../ui/captionLabel';
import { stepSizeKey } from '../../style/SizeKit';

// The size a frame takes when it stops hugging before the canvas has said how large the selected frame is drawn.
const FIXED_WIDTH_PX = 400;
const FIXED_HEIGHT_PX = 300;

// Turned Fixed, a side starts at what the selected frame shows now, so nothing jumps; bounded as every size is.
function fixedStart(canvas: ComponentCanvasControl, state: CanvasOpen, side: 'width' | 'height'): number {
  const box = state.picked.kind === 'group' ? { kind: 'group' as const, key: state.picked.key } : { kind: 'frame' as const, key: state.frame };
  const drawn = canvas.drawnSize(box)?.[side];
  const pixels = drawn === undefined || drawn === 0 ? (side === 'width' ? FIXED_WIDTH_PX : FIXED_HEIGHT_PX) : Math.round(drawn);
  return Math.min(Math.max(pixels, CANVAS_LIMITS.sizePxMin), CANVAS_LIMITS.sizePxMax);
}

export function ComponentCanvasPanel({ canvas, state }: { readonly canvas: ComponentCanvasControl; readonly state: CanvasOpen }) {
  const translate = useTranslate();
  const frame = state.layout.frames.find((candidate) => candidate.key === state.frame) ?? state.layout.frames[0];
  assert(frame !== undefined, 'An open canvas has a frame');
  return (
    <div className="component-canvas-panel" data-testid="component-canvas-panel">
      <div className="props-title">
        <ComponentFillIcon size={16} />
        <span className="component-canvas-panel-name">{prettyComponentName(state.component.name)}</span>
        <span className="badge">{translate('componentCanvas.panel.frames', { count: state.layout.frames.length })}</span>
      </div>
      <section className="component-canvas-section component-canvas-scope-row">
        <CanvasSectionHeading canvas={canvas} state={state} section="frame" look="field" title={translate('componentCanvas.panel.scope.label')} />
      </section>
      {state.subject === 'root' ? <RootSection canvas={canvas} state={state} /> : <FrameSection canvas={canvas} state={state} />}
    </div>
  );
}

function FrameSection({ canvas, state }: { readonly canvas: ComponentCanvasControl; readonly state: CanvasOpen }) {
  const translate = useTranslate();
  const targets = frameLayoutTargets(state);
  // A group's box sizes the group (Hug or Fixed); a frame's box sizes the frame (Fill or Fixed).
  const group = groupSizes(state);
  return (
    <>
      {/* One section per subject, as the canvas root's is: a heading, then its fields. */}
      <section className="component-canvas-section" aria-label={translate('componentCanvas.panel.frame')}>
        <SectionTitle title={translate('componentCanvas.panel.frame')} />
        <SizeField side="width" canvas={canvas} state={state} group={group} />
        <SizeField side="height" canvas={canvas} state={state} group={group} />
        <BackgroundField canvas={canvas} state={state} />
      </section>
      {targets.length > 0 && <LayoutSection canvas={canvas} state={state} targets={targets} />}
    </>
  );
}

// One side's size field, whichever box is selected: one element either way, its content drawn by the frame's or the
// group's field called in place, so selecting a group after a frame changes its words and choices and never mounts the
// field again (the selection-follow suite pins that). Each draws the same elements and calls the same one hook.
function SizeField({
  side,
  canvas,
  state,
  group,
}: {
  readonly side: 'width' | 'height';
  readonly canvas: ComponentCanvasControl;
  readonly state: CanvasOpen;
  readonly group: { readonly depth: number; readonly groups: readonly string[] } | undefined;
}) {
  return group === undefined ? LengthField({ side, canvas, state }) : GroupLengthField({ side, canvas, state, group });
}

function SectionTitle({ title, extra }: { readonly title: string; readonly extra?: ReactNode }) {
  return (
    <div className="component-canvas-heading-row">
      <span className="component-canvas-heading-title">
        {title}
        {extra}
      </span>
    </div>
  );
}

/**
 * The levels a box's Layout arranges: every group of several the scope holds whole, while a group's box is selected.
 * None for a frame's box (selected through it or its component), whatever the scope reaches: a frame holds only its
 * component, drawn as a block, so it has nothing to lay out and Frame settings shows no Layout for it (the owner's rule;
 * All frames reaches every group, whose layouts would otherwise be offered under a frame that has none). A group around
 * one box has no direction to choose either (owner: direction only matters with two or more), even where All frames
 * also reaches groups of several. Exported for its test.
 */
export function frameLayoutTargets(state: CanvasOpen): readonly string[] {
  const tree = groupFrames(state.layout.frames);
  const places = boxPlaces(tree);
  const place = selectedPlace(state, places);
  if (place.kind === 'frame' || heldBoxes(places, place).length < 2) {
    return [];
  }
  return layoutTargets(tree, new Set(framesInScope(state)));
}

// While a group's box is selected: its depth and the groups at that depth the scope reaches, whose own size the fields
// edit (useDesktopComponentCanvas.ts groupSizeTarget writes it the same way). Undefined for a frame's box.
function groupSizes(state: CanvasOpen): { readonly depth: number; readonly groups: readonly string[] } | undefined {
  if (state.picked.kind !== 'group') {
    return undefined;
  }
  const places = boxPlaces(groupFrames(state.layout.frames));
  const place = selectedPlace(state, places);
  const scope = state.scopes.frame;
  const groups = places.filter((candidate) => candidate.kind === 'group' && candidate.depth === place.depth && scopeHolds(scope, candidate.key));
  assert(
    groups.some((candidate) => candidate.key === place.key),
    'The scope reaches the selected group',
  );
  return { depth: place.depth, groups: groups.map((candidate) => candidate.key) };
}

// The frames Frame settings' scope reaches; none at a root scope.
function framesInScope(state: CanvasOpen): readonly string[] {
  const scope = state.scopes.frame;
  return state.layout.frames.map((candidate) => candidate.key).filter((key) => scopeHolds(scope, key));
}

// How the direct children of each level the control arranges are laid out: the canvas's own and every group's (while
// <html> is selected), or every group the scope holds. The heading's own label says what is set, as every field label in
// Frame settings does: blue where a level is chosen here, the Style panel's orange where the levels differ, plain where
// nothing is chosen; either coloured label offers Reset, which puts every level back to its default.
//
// One choice is always marked: the first level's (the canvas's own on the root, else the outermost group's), chosen or
// default. Levels that differ used to mark none, which read as no layout at all (owner report: at This component no
// arrow was lit); the orange label now says they differ, and pressing the marked choice still gives it to them all.
function LayoutSection({
  canvas,
  state,
  targets,
}: {
  readonly canvas: ComponentCanvasControl;
  readonly state: CanvasOpen;
  readonly targets: readonly string[];
}) {
  const translate = useTranslate();
  const title = translate('componentCanvas.panel.layout');
  const levels = canvasLevels(groupFrames(state.layout.frames), state.layout.frames);
  const found = targets.map((level) => levelArrangement(state.settings.components[state.component.file], level, levels));
  const first = found[0];
  assert(first !== undefined, 'A Layout control arranges a level');
  const value = first.value;
  const mixed = found.some((level) => level.value !== value);
  const chosen = found.some((level) => level.chosen);
  // Drawn with the Style panel's direction icons; each choice's words (Row, Column, Wrap) are its tooltip and name.
  const option = (arrangement: CanvasArrangement, icon: ReactNode, name: string) => ({
    value: arrangement,
    label: icon,
    ariaLabel: name,
    tooltip: name,
  });
  const options = [
    option('row', <ArrowRightIcon />, translate('componentCanvas.panel.layout.row')),
    option('column', <ArrowDownIcon />, translate('componentCanvas.panel.layout.column')),
    option('wrap', <RowWrapIcon />, translate('componentCanvas.panel.layout.wrap')),
  ];
  assert(
    options.some((candidate) => candidate.value === value),
    'The Layout control marks one of its choices',
  );
  return (
    <section className="component-canvas-section" aria-label={title}>
      <div className="component-canvas-heading-row">
        <span className="component-canvas-heading-title">
          <ResetLabel
            label={title}
            active={chosen || mixed}
            tone={mixed ? 'overridden' : undefined}
            tip={mixed ? translate('componentCanvas.level.mixedLayout') : undefined}
            onReset={() => canvas.setArrangement(targets, undefined)}
          />
        </span>
        {/* The layout is never shared: at All components it says whose it is. */}
        {state.scopes.frame === PROJECT_SCOPE && <span className="component-canvas-own">{translate('componentCanvas.panel.scope.component')}</span>}
      </div>
      <div className="props-field">
        <SegmentedControl<CanvasArrangement>
          // Levels of their own: the highlight never slides over from the levels shown before.
          key={targets.join('\n')}
          className="component-canvas-arrangement"
          ariaLabel={title}
          value={value}
          options={options}
          onChange={(next) => {
            // Levels that differ take the marked choice too: it is only the first level's.
            if (next !== value || mixed) {
              canvas.setArrangement(targets, next);
            }
          }}
        />
      </div>
    </section>
  );
}

// The canvas itself, while its root (the page's <html>) is selected: its background, the surface every frame sits on,
// for this component's canvas or every component's, and how the whole canvas is laid out: its top level and every group
// in it (rootLayoutTargets). Its classes are the Settings panel's class field (canvasFrameSettings.tsx), at the same
// choice.
function RootSection({ canvas, state }: { readonly canvas: ComponentCanvasControl; readonly state: CanvasOpen }) {
  const translate = useTranslate();
  const title = translate('componentCanvas.panel.root.title');
  return (
    <>
      <section className="component-canvas-section" aria-label={title}>
        <SectionTitle title={title} extra={<InfoHint text={translate('componentCanvas.panel.root.about')} />} />
        <BackgroundField canvas={canvas} state={state} />
      </section>
      <LayoutSection canvas={canvas} state={state} targets={rootLayoutTargets(groupFrames(state.layout.frames))} />
    </>
  );
}

interface Differences {
  /** Whether the frames in scope show different values: the field then says Mixed rather than one frame's value. */
  readonly mixed: boolean;
  /** What the label's tip says: that the frames differ, and which keep a value of their own. */
  readonly tip: string | undefined;
  /** How many frames in scope Reset would change. */
  readonly count: number;
}

// How the frames in scope stand for `setting`, said in the label's tip.
function differences(state: CanvasOpen, setting: SharedSetting, translate: Translator): Differences {
  const scope = state.scopes.frame;
  if (scope === PROJECT_SCOPE || scope === COMPONENT_SCOPE) {
    return { mixed: false, tip: undefined, count: 0 };
  }
  const settings = state.settings.components[state.component.file];
  const frames = state.layout.frames.map((candidate) => candidate.key);
  const mixed = settingMixed(settings, frames, scope, setting);
  const found = sharedOverrides(settings, frames, scope, setting);
  const reached = framesInScope(state).length;
  assert(found.length <= reached, 'Only frames in scope keep their own value');
  const differ = mixed ? translate('componentCanvas.level.mixed', { count: reached }) : undefined;
  if (found.length === 0) {
    return { mixed, tip: differ, count: 0 };
  }
  const count = translate('componentCanvas.level.overrides', { count: found.length });
  // The selected frame among them is said first.
  const own = found.includes(state.frame) && reached > 1 ? `${translate('componentCanvas.level.frame')}. ${count}` : count;
  return { mixed, tip: differ === undefined ? own : `${differ} ${own}`, count: found.length };
}

// What the frames in scope show where they all show the same: any one of them speaks for all.
function sharedFrame(state: CanvasOpen) {
  const key = framesInScope(state)[0];
  assert(key !== undefined, 'A frame scope reaches a frame');
  return resolveFrame(state.settings.components[state.component.file], key);
}

function LengthField({ side, canvas, state }: { readonly side: 'width' | 'height'; readonly canvas: ComponentCanvasControl; readonly state: CanvasOpen }) {
  const translate = useTranslate();
  const label = translate(side === 'width' ? 'componentCanvas.panel.width' : 'componentCanvas.panel.height');
  const scope = state.scopes.frame;
  const settings = state.settings.components[state.component.file];
  // What the frames in scope show; while the selected frame is being resized on the canvas, the size the pointer gives it.
  const dragged = state.resizing?.kind === 'frame' && state.resizing.frame === state.frame ? state.resizing[side] : undefined;
  // Frames in scope that differ: hug and fixed together select neither; fixed sizes alone leave the pixels empty.
  const lengths = sideValues(state, side);
  const shownMixed = dragged === undefined && lengths.length > 1;
  const value = dragged ?? (shownMixed ? (lengths.every((length) => length !== 'hug') ? 'mixed' : 'unknown') : sharedFrame(state)[side]);
  const own = settings?.frames?.[scope]?.[side] !== undefined;
  const { tip, count } = differences(state, side, translate);
  const wider = own || tip !== undefined ? undefined : widerSource(state, side, translate);
  // Hug over all frames is what no setting says, so it is written as no setting rather than as "hug".
  const set = (next: FrameLength) => canvas.edit({ kind: 'field', field: side, value: next === 'hug' && scope === '' ? undefined : next });
  return (
    <div className="props-field">
      <FieldTitle>
        {wider === undefined ? (
          <ResetLabel
            label={label}
            active={own || count > 0}
            tone={tip === undefined ? undefined : 'overridden'}
            tip={tip}
            onReset={() => (count === 0 ? canvas.edit({ kind: 'field', field: side, value: undefined }) : canvas.resetOverrides('frame', side))}
          />
        ) : (
          <InheritedLabel label={label} tip={wider} />
        )}
      </FieldTitle>
      <LengthControl label={label} value={value} role="frame" fixedStart={() => fixedStart(canvas, state, side)} onSet={set} />
    </div>
  );
}

// A group's own size (canvasBoxSizes.ts), while its box is selected: Hug around what it holds, or Fixed. The groups at its
// depth the scope reaches show it; the label is blue where the scope sets it, orange where a narrower group keeps its own
// (Reset gives them this one) or where the value comes from a wider scope, as a frame's size field does.
function GroupLengthField({
  side,
  canvas,
  state,
  group,
}: {
  readonly side: 'width' | 'height';
  readonly canvas: ComponentCanvasControl;
  readonly state: CanvasOpen;
  readonly group: { readonly depth: number; readonly groups: readonly string[] };
}) {
  const translate = useTranslate();
  const label = translate(side === 'width' ? 'componentCanvas.panel.width' : 'componentCanvas.panel.height');
  const scope = state.scopes.frame;
  const settings = state.settings.components[state.component.file];
  assert(state.picked.kind === 'group', 'A group size field is shown for a selected group');
  const selected = state.picked.key;
  const lengths = [...new Set(group.groups.map((key) => resolveBox(settings, group.depth, key)[side]))];
  // While the selected group's edge is dragged on the canvas, the size the pointer gives it.
  const dragged = state.resizing?.kind === 'group' && state.resizing.frame === selected ? state.resizing[side] : undefined;
  const shown = lengths.length > 1 ? (lengths.every((length) => length !== 'hug') ? 'mixed' : 'unknown') : (lengths[0] ?? 'hug');
  const value = dragged ?? shown;
  const own = settings?.boxes?.[String(group.depth)]?.[scope]?.[side] !== undefined;
  const overrides = boxOverrides(settings, group.depth, group.groups, scope, side);
  const tip = overrides.length === 0 ? undefined : translate('componentCanvas.level.overrides', { count: overrides.length });
  const source = boxSource(settings, group.depth, selected, side);
  const frame = state.layout.frames.find((candidate) => candidate.key === state.frame);
  assert(frame !== undefined, 'The selected frame is a frame of the canvas');
  const wider = own || tip !== undefined || source === undefined || source === scope ? undefined : levelTip(source, frame, translate);
  // Hug at the widest scope is what no setting says, so it is written as none.
  const set = (next: FrameLength) => canvas.edit({ kind: 'field', field: side, value: next === 'hug' && scope === '' ? undefined : next });
  return (
    <div className="props-field">
      <FieldTitle>
        {wider === undefined ? (
          <ResetLabel
            label={label}
            active={own || overrides.length > 0}
            tone={tip === undefined ? undefined : 'overridden'}
            tip={tip}
            onReset={() => (overrides.length === 0 ? canvas.edit({ kind: 'field', field: side, value: undefined }) : canvas.resetOverrides('frame', side))}
          />
        ) : (
          <InheritedLabel label={label} tip={wider} />
        )}
      </FieldTitle>
      <LengthControl label={label} value={value} role="group" fixedStart={() => fixedStart(canvas, state, side)} onSet={set} />
    </div>
  );
}

// A side's choice and its pixels. What a side does when it is not fixed depends on the box: a group hugs what it holds,
// a frame fills the box it sits in (canvasChrome.ts fillRules); both are stored as `hug`, the not-fixed value, so the
// file keeps one form whatever the box (owner: a parent offers Hug or Fixed, a child Fill or Fixed).
function LengthControl({
  label,
  value,
  role,
  fixedStart: start,
  onSet,
}: {
  readonly label: string;
  readonly value: FrameLength | 'mixed' | 'unknown';
  readonly role: 'frame' | 'group';
  readonly fixedStart: () => number;
  readonly onSet: (next: FrameLength) => void;
}) {
  const translate = useTranslate();
  return (
    <div className="component-canvas-length">
      <SegmentedControl<'hug' | 'fixed' | 'unknown'>
        ariaLabel={label}
        value={value === 'hug' ? 'hug' : value === 'unknown' ? 'unknown' : 'fixed'}
        options={[
          { value: 'hug', label: translate(role === 'group' ? 'componentCanvas.panel.hug' : 'componentCanvas.panel.fill') },
          { value: 'fixed', label: translate('componentCanvas.panel.fixed') },
        ]}
        onChange={(mode) => onSet(mode === 'hug' ? 'hug' : start())}
      />
      {value !== 'hug' && value !== 'unknown' && (
        <CommitInput
          ariaLabel={translate('componentCanvas.panel.pixels', { side: label })}
          value={value === 'mixed' ? '' : String(value)}
          {...(value === 'mixed' ? { placeholder: translate('componentCanvas.panel.mixed') } : {})}
          suffix="px"
          stepMin={CANVAS_LIMITS.sizePxMin}
          onCommit={(text) => {
            const pixels = Math.round(Number(text));
            if (Number.isFinite(pixels)) {
              onSet(Math.min(Math.max(pixels, CANVAS_LIMITS.sizePxMin), CANVAS_LIMITS.sizePxMax));
            }
          }}
        />
      )}
    </div>
  );
}

/**
 * Where a frame setting the scope does not set comes from, as the inherited label's tip: a wider entry (All frames,
 * seen from This frame, or a group's). Undefined where no entry gives it (the frame hugs, or shows no background).
 */
function widerSource(state: CanvasOpen, setting: SharedSetting, translate: Translator): string | undefined {
  const scope = state.scopes.frame;
  if (scope === PROJECT_SCOPE || scope === COMPONENT_SCOPE) {
    return undefined;
  }
  const settings = state.settings.components[state.component.file];
  const source = resolveFrame(settings, scope).origins.get(setting);
  if (source === undefined) {
    return undefined;
  }
  assert(source !== scope, 'A value the scope sets itself is its own, not inherited');
  const frame = state.layout.frames.find((candidate) => candidate.key === state.frame);
  assert(frame !== undefined, 'The selected frame is a frame of the canvas');
  return levelTip(source, frame, translate);
}

// A label whose value comes from a wider level: the Style panel's orange for an inherited value, its tip saying where
// it is set. Nothing to reset here, since nothing here holds it: an edit sets the field's own value over it.
function InheritedLabel({ label, tip }: { readonly label: string; readonly tip: string | undefined }) {
  return (
    <span className="prop-label embed-editor_prop-orange component-canvas-inherited" data-tooltip={tip}>
      {label}
    </span>
  );
}

// The distinct sizes the frames in scope show for a side, so the field can tell when they differ.
function sideValues(state: CanvasOpen, side: 'width' | 'height'): readonly FrameLength[] {
  const settings = state.settings.components[state.component.file];
  const shown = new Set(framesInScope(state).map((key) => resolveFrame(settings, key)[side]));
  assert(shown.size <= state.layout.frames.length, 'Each frame shows one size for a side');
  return [...shown];
}

// The background the frames in scope show: their own, a wider scope's, the component's, or the project's canvas
// background. A value set here is the blue label (reset clears it); one that comes from a wider level is the orange,
// inherited label, as the Style panel shows an inherited value; frames in scope that keep their own make it orange
// with a reset that gives them this one.
function BackgroundField({ canvas, state }: { readonly canvas: ComponentCanvasControl; readonly state: CanvasOpen }) {
  const translate = useTranslate();
  const scope = state.scopes.frame;
  // At a root scope the field is the canvas surface: the component's own, else the project's (inherited at the component).
  const rootScope = scope === PROJECT_SCOPE || scope === COMPONENT_SCOPE;
  const root = canvasRoot(state.settings, state.component.file);
  const settings = state.settings.components[state.component.file];
  const rootOwn = scope === PROJECT_SCOPE ? state.settings.background : settings?.root?.background;
  const shown = rootScope
    ? { value: rootOwn ?? (scope === COMPONENT_SCOPE ? root.background : undefined) }
    : frameBackground(state.settings, sharedFrame(state), state.component.file);
  const own = rootScope ? rootOwn !== undefined : settings?.frames?.[scope]?.background !== undefined;
  const { tip, count, mixed } = differences(state, 'background', translate);
  const inherited = !own && shown.value !== undefined && tip === undefined;
  // Frames in scope that differ show no one colour: the swatch is empty and the field says Mixed.
  const differ = !rootScope && mixed;
  const value = differ ? undefined : shown.value;
  const label = translate('componentCanvas.panel.background');
  assert(rootScope || state.subject === 'frame', 'The canvas root’s background is set at a root scope');
  const commit = (color: string) => {
    const trimmed = color.trim();
    // Transparent over every frame is what no setting says; for the project it is a setting of its own (no canvas grey).
    const clear = trimmed === '' || (trimmed === 'transparent' && scope === '');
    canvas.edit({ kind: 'background', value: clear ? undefined : trimmed });
  };
  return (
    <div className="props-field">
      <FieldTitle>
        {inherited ? (
          // The canvas root borrows only from every component's canvas, and says so; a frame says which level gives it.
          <InheritedLabel label={label} tip={rootScope ? translate('componentCanvas.panel.scope.project') : widerSource(state, 'background', translate)} />
        ) : (
          <ResetLabel
            label={label}
            active={own || count > 0}
            tone={tip === undefined ? undefined : 'overridden'}
            tip={tip}
            onReset={() => (count === 0 ? canvas.edit({ kind: 'background', value: undefined }) : canvas.resetOverrides('frame', 'background'))}
          />
        )}
      </FieldTitle>
      <div
        className="component-canvas-color"
        // A colour borrowed from every component's canvas shows only as the empty field's placeholder: Backspace or Delete
        // there removes it here (Transparent, the page's own background), as in the class field. Read on the row, since
        // what is typed into is the variable editor drawn over the input.
        onKeyDownCapture={(event) => {
          const borrowed = scope === COMPONENT_SCOPE && inherited;
          if (borrowed && !event.repeat && emptyTextField(event) && (event.key === 'Backspace' || event.key === 'Delete')) {
            event.preventDefault();
            commit('transparent');
          }
        }}
      >
        <ColorSwatch
          value={value ?? 'transparent'}
          ariaLabel={label}
          onChange={(color, live) => {
            // Dragging paints the frames at once and saves nothing; letting go saves once. A value let go of that is
            // what was there (a cancel) takes the paint back; any other stays until the saved one replaces it.
            if (live) {
              canvas.paintBackground(color);
            } else {
              canvas.paintBackground(undefined, color.trim() === (value ?? 'transparent').trim() ? 'restore' : 'keep');
              commit(color);
            }
          }}
        />
        <BackgroundInput
          value={own && !differ ? (value ?? '') : ''}
          placeholder={differ ? translate('componentCanvas.panel.mixed') : inherited ? (value ?? '') : translate('componentCanvas.panel.transparent')}
          label={label}
          connectLabel={translate('componentCanvas.panel.backgroundVariable')}
          onCommit={commit}
        />
      </div>
    </div>
  );
}

// Whether a key landed in an empty text field of the row itself, not in a popover opened from it (a portal's events
// reach the row through React, from outside its element).
function emptyTextField(event: KeyboardEvent<HTMLElement>): boolean {
  const target = event.target;
  if (!(target instanceof Element) || !event.currentTarget.contains(target)) {
    return false;
  }
  if (target instanceof HTMLInputElement) {
    return target.value === '';
  }
  return target.matches('[contenteditable="true"]') && target.textContent === '';
}

// The background's text, with the Style panel's variable button beside it: a picked variable is written as
// `var(--name)` at once, so the canvas follows the variable's later edits. Typed text commits on Enter or leaving.
function BackgroundInput({
  value,
  placeholder,
  label,
  connectLabel,
  onCommit,
}: {
  readonly value: string;
  readonly placeholder: string;
  readonly label: string;
  readonly connectLabel: string;
  readonly onCommit: (text: string) => void;
}) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  return (
    <VariableConnect
      code
      className="is-fill"
      ariaLabel={connectLabel}
      prop="background-color"
      onPick={(binding) => {
        setDraft(binding);
        onCommit(binding);
      }}
    >
      <input
        className="u-input"
        value={draft}
        placeholder={placeholder}
        aria-label={label}
        spellCheck={false}
        maxLength={CANVAS_LIMITS.backgroundCharsMax}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={() => {
          if (draft !== value) {
            onCommit(draft);
          }
        }}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            event.currentTarget.blur();
          } else if (event.key === 'Escape') {
            setDraft(value);
          }
        }}
      />
    </VariableConnect>
  );
}

// A field's title in the props panel's own label (styles.css `.props-field label`): one size, colour and gap to its
// control for every field, whether the title is plain text or a label that resets its value. A press on it activates
// nothing, as the props panel's labels do not (PropFieldLabel.tsx).
function FieldTitle({ children }: { readonly children: ReactNode }) {
  return (
    <label htmlFor={CAPTION_LABEL_FOR} onClick={(event) => event.preventDefault()}>
      {children}
    </label>
  );
}

// A text box that changes nothing while typed: Enter or leaving the field commits, Escape puts the value back.
function CommitInput({
  value,
  ariaLabel,
  placeholder,
  suffix,
  disabled,
  stepMin,
  onCommit,
}: {
  readonly value: string;
  readonly ariaLabel: string;
  readonly placeholder?: string;
  readonly suffix?: string;
  readonly disabled?: boolean;
  /**
   * A number field: Up and Down step the number under the caret as the Style panel's size fields do (Shift by 10,
   * Option by a tenth), never below this, and each step applies at once, the caret staying where it was.
   */
  readonly stepMin?: number;
  readonly onCommit: (text: string) => void;
}) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  const commit = () => {
    if (draft !== value) {
      onCommit(draft);
    }
  };
  return (
    <span className="component-canvas-input">
      <input
        className="u-input"
        value={draft}
        aria-label={ariaLabel}
        spellCheck={false}
        disabled={disabled ?? false}
        {...(placeholder === undefined ? {} : { placeholder })}
        maxLength={CANVAS_LIMITS.valueCharsMax}
        onChange={(event) => setDraft(event.currentTarget.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            commit();
          } else if (event.key === 'Escape') {
            setDraft(value);
          } else if (stepMin !== undefined) {
            // The Style panel's own stepping: it writes the stepped text into the field and puts the caret back.
            const stepped = stepSizeKey(event);
            if (stepped !== undefined) {
              const pixels = Math.round(Number(stepped));
              const text = Number.isFinite(pixels) && pixels < stepMin ? String(stepMin) : stepped;
              // Under the least size, the field shows the least size it was given.
              const input: HTMLInputElement = event.currentTarget;
              input.value = text;
              setDraft(text);
              onCommit(text);
            }
          }
        }}
      />
      {suffix !== undefined && <span className="component-canvas-suffix">{suffix}</span>}
    </span>
  );
}
