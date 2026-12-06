// Where the next edit goes, as one compact dropdown: Frame settings has one over its size, background and layout, the
// Settings panel one over its preview values; each row says how many frames it reaches, and pointing at a row outlines
// exactly those frames on the canvas. Frame settings offers two (boxScopes): "This frame", the selected box alone (a
// group's box reaches the frames inside it), and "All frames", every box at the selected box's depth across the canvas.
// A value set at This frame wins over the All-frames value on that frame, and the fields say so in the Style panel's
// colours (ComponentCanvasPanel.tsx). The Settings panel's preview values also offer each split value the frame shows
// ("All play frames") and a selected group's values (frameScopes). A row that would reach exactly the frames another
// reaches is left out. A new selection starts Frame settings at All frames, This frame being the override, and the
// preview values at the frame (useDesktopComponentCanvas.ts scopesAfterSelect); on the canvas root the background and
// classes choose between this component's canvas and every component's.
import { CANVAS_LIMITS, frameKey, keyPairs, scopeHolds } from '../../../../shared/properties/componentCanvas';
import { boxPlaces, groupFrames, levelFrames, levelScope, placeOf, type CanvasBoxPlace } from './canvasGroups';
import { assert } from '../../../../shared/core/assert';
import Dropdown, { type DropdownOption } from '../../../ui/Dropdown';
import { useTranslate } from '../../../lib/i18n/useTranslate';
import type { Translator } from '../../../lib/i18n/localeContext';
import { COMPONENT_SCOPE, PROJECT_SCOPE, type CanvasOpen, type CanvasSection, type ComponentCanvasControl } from './componentCanvasSession';
import type { ModelFrame } from './canvasModel';
import { partLabel } from './frameLabel';
import { CAPTION_LABEL_FOR } from '../../../ui/captionLabel';
import './componentCanvas.css';

export interface CanvasScope {
  readonly value: string;
  readonly label: string;
  /** How many frames it reaches, quiet beside the label. */
  readonly hint: string;
  /** The whole of what it covers (`variant: play`), where the label shortens it. */
  readonly title?: string;
  /** The frames it reaches, for the canvas outline while it is pointed at. */
  readonly frames: readonly string[];
}

/**
 * The scopes a frame's edits can go to, narrowest first. `group` is the key of a group box selected around the frame
 * (several split values at once), offered after the frame's own. A scope reaching the same frames as one before it is
 * left out, so every row changes something different.
 */
export function frameScopes(frame: ModelFrame, frames: readonly string[], translate: Translator, group?: string): readonly CanvasScope[] {
  const reach = (scope: string): readonly string[] => frames.filter((key) => scopeHolds(scope, key));
  const count = (scope: string): string => translate('componentCanvas.panel.frames', { count: reach(scope).length });
  const valueOf = (part: ModelFrame['parts'][number]): string =>
    part.value.kind === 'unset' ? translate('componentCanvas.frame.unset') : String(part.value.value);
  const grouped = group === undefined ? [] : frame.parts.filter((part) => keyPairs(group).includes(frameKey([part])));
  const candidates: readonly Omit<CanvasScope, 'hint' | 'frames'>[] = [
    { value: frame.key, label: translate('componentCanvas.panel.scope.frame') },
    ...(group === undefined || grouped.length < 2
      ? []
      : [
          {
            value: group,
            label: translate('componentCanvas.scope.valueFrames', { value: grouped.map(valueOf).join(' · ') }),
            title: grouped.map((part) => partLabel(part, translate)).join(' · '),
          },
        ]),
    ...frame.parts.map((part) => ({
      value: frameKey([part]),
      label: translate('componentCanvas.scope.valueFrames', { value: valueOf(part) }),
      title: partLabel(part, translate),
    })),
    { value: '', label: translate('componentCanvas.panel.scope.all') },
  ];
  // The frames each reaches, as a set: a row that reaches what an earlier one does is the same choice twice. All
  // frames is kept over a value that every frame shows, since that is what it is.
  const seen = new Set<string>();
  const distinct: CanvasScope[] = [];
  for (const candidate of candidates) {
    const reached = reach(candidate.value);
    const signature = reached.join('\n');
    const allToo = candidate.value !== '' && reached.length === frames.length && candidate.value !== frame.key;
    if (!seen.has(signature) && !allToo) {
      seen.add(signature);
      distinct.push({ ...candidate, hint: count(candidate.value), frames: reached });
    }
  }
  assert(distinct.length > 0, 'A frame has a scope of its own');
  return distinct;
}

/**
 * Frame settings' scopes for the selected box: This frame (the box's own key: a group's, or the frame's) and All frames
 * (every box at its depth, stored at the one key that reaches exactly their frames: canvasGroups.ts levelScope). All
 * frames is left out where it would reach what This frame does (the box is alone at its depth) or where no one key
 * reaches its frames.
 */
export function boxScopes(state: CanvasOpen, translate: Translator): readonly CanvasScope[] {
  const frames = state.layout.frames.map((candidate) => candidate.key);
  assert(frames.length <= CANVAS_LIMITS.framesMax, 'A canvas has a bounded number of frames');
  const places = boxPlaces(groupFrames(state.layout.frames));
  const place = selectedPlace(state, places);
  const reach = (scope: string): readonly string[] => frames.filter((key) => scopeHolds(scope, key));
  const row = (value: string, label: string): CanvasScope => {
    const reached = reach(value);
    return { value, label, hint: translate('componentCanvas.panel.frames', { count: reached.length }), frames: reached };
  };
  const own = row(place.key, translate('componentCanvas.panel.scope.frame'));
  assert(
    own.frames.join('\n') === [...place.frames].sort((left, right) => frames.indexOf(left) - frames.indexOf(right)).join('\n'),
    'This frame reaches the frames inside the box',
  );
  const level = levelFrames(places, place.depth);
  const wide = levelScope(places, frames, level);
  if (wide === undefined || reach(wide).length === own.frames.length) {
    return [own];
  }
  assert(reach(wide).length === level.length, 'All frames reaches every frame at the box’s depth');
  return [own, row(wide, translate('componentCanvas.panel.scope.all'))];
}

/** Where the selected box sits: a selected group's box, else the selected frame's own box. */
export function selectedPlace(state: Pick<CanvasOpen, 'frame' | 'picked' | 'subject'>, places: readonly CanvasBoxPlace[]): CanvasBoxPlace {
  const box =
    state.picked.kind === 'group' && state.subject === 'frame'
      ? { kind: 'group' as const, key: state.picked.key }
      : { kind: 'frame' as const, key: state.frame };
  const place = placeOf(places, box);
  assert(place !== undefined, 'The selected box is a box of the canvas');
  return place;
}

/** The canvas root's scopes: this component's canvas, or every component's. */
function rootScopes(translate: Translator, frames: readonly string[]): readonly CanvasScope[] {
  return [
    { value: COMPONENT_SCOPE, label: translate('componentCanvas.panel.scope.component'), hint: '', frames },
    { value: PROJECT_SCOPE, label: translate('componentCanvas.panel.scope.project'), hint: '', frames },
  ];
}

/** The scopes a section offers now; the section's own value is always one of them. */
export function sectionScopes(state: CanvasOpen, section: CanvasSection, translate: Translator): readonly CanvasScope[] {
  const frames = state.layout.frames.map((candidate) => candidate.key);
  if (state.subject === 'root' && section === 'frame') {
    return rootScopes(translate, frames);
  }
  const frame = state.layout.frames.find((candidate) => candidate.key === state.frame);
  if (frame === undefined) {
    return [];
  }
  if (section === 'frame') {
    return boxScopes(state, translate);
  }
  return frameScopes(frame, frames, translate, state.picked.kind === 'group' && state.subject === 'frame' ? state.picked.key : undefined);
}

/**
 * Where a section's edits go. `heading` (the Settings panel, over its preview values): the title, and the dropdown at the
 * row's end. `field` (Frame settings): a field of the Props panel's own look, the title as its label above the dropdown
 * at the card's full width, so it lines up with every field under it.
 */
export function CanvasSectionHeading({
  canvas,
  state,
  section,
  title,
  look = 'heading',
}: {
  readonly canvas: ComponentCanvasControl;
  readonly state: CanvasOpen;
  readonly section: CanvasSection;
  readonly title: string;
  readonly look?: 'heading' | 'field';
}) {
  const translate = useTranslate();
  const scopes = sectionScopes(state, section, translate);
  const frames = state.layout.frames.map((candidate) => candidate.key);
  const chosen = state.scopes[section];
  // A set kept across a change of frames may reach what another row names: that row is shown, since it is the same set.
  const reached = frames.filter((key) => scopeHolds(chosen, key)).join('\n');
  const value = (scopes.find((scope) => scope.value === chosen) ?? scopes.find((scope) => scope.frames.join('\n') === reached))?.value ?? chosen;
  const options: readonly DropdownOption[] = scopes.map((scope) => ({
    value: scope.value,
    label: scope.label,
    ...(scope.hint === '' ? {} : { hint: scope.hint }),
    ...(scope.title === undefined ? {} : { title: scope.title }),
  }));
  const framesOf = (scope: string | undefined): readonly string[] | undefined => scopes.find((candidate) => candidate.value === scope)?.frames;
  const listed = scopes.some((scope) => scope.value === value);
  const dropdown = (
    <Dropdown
      className={look === 'field' ? 'component-canvas-scope is-field' : 'component-canvas-scope'}
      menuClassName="component-canvas-scope-menu"
      ariaLabel={translate('componentCanvas.panel.scope.label')}
      value={value}
      options={options}
      menuWidthMin={200}
      // The rows pointed at or arrowed to outline their frames; none once the menu closes or the pointer leaves the rows.
      onHighlight={(scope) => canvas.showTargets(scope === undefined ? undefined : framesOf(scope))}
      onChange={(scope) => {
        canvas.showTargets(undefined);
        canvas.setScope(section, scope);
      }}
    />
  );
  if (look === 'field') {
    // One choice is still shown, so the card always says where its edits go.
    return listed ? (
      <div className="props-field component-canvas-scope-field">
        <label htmlFor={CAPTION_LABEL_FOR} onClick={(event) => event.preventDefault()}>
          {title}
        </label>
        {dropdown}
      </div>
    ) : undefined;
  }
  return (
    <div className="component-canvas-heading-row">
      <span className="component-canvas-heading-title">{title}</span>
      {scopes.length > 1 && listed && dropdown}
    </div>
  );
}
