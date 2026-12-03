import { centralIcon } from '../../ui/central/CentralIcon';
import { add as centralAdd, code as centralCode, filter as centralFilter, more as centralMore } from '../../ui/central/centralGeometry';
import { CodeBlock, CodeInline } from '../../ui/CodeBlock';
import type { RawLayer } from './model/rawLayer';
// Layered 2D and 3D transforms — move, scale, rotate, skew — each axis a
// number with a unit, and the filters row beside them (EffectsSection.tsx).

import { useEffect, useRef, useState } from 'react';
import { parseHideable, serializeHideable, type Hideable } from './model/hideable';
import TransformSettings from './TransformSettings';
import { takeSelfPerspective, withSelfPerspective } from './model/transformSettings';
import DragSlider from '../../ui/DragSlider';
import SegmentedControl, { type SegmentedOption } from '../../ui/SegmentedControl';
import useScrub from './components/useScrub';
import LayerList from './LayerList';
import LayerPopover from './LayerPopover';
import VariableConnect from './VariableConnect';
import {
  parseTransforms,
  serializeTransforms,
  blankTransform,
  retypeTransform,
  transformLabel,
  hasZ,
  IDENTITY,
  type Transform,
  type TransformLayer,
  type TransformPatch,
  type TransformType,
} from './model/transform';
import { transformAxisIcon, transformTypeIcon, LockIcon, UnlockIcon } from './transformIcons';
import { parseFilters, serializeFilters, blankFilter, filterLabel, type FilterLayer } from './model/filter';
import FilterEditor from './FilterFields';
import { useExternalDraft } from './model/fieldHooks';
import { displayOf } from './model/styleDisplay';
import { useLengthUnit } from './model/lengthUnit';
import { projectLength, type LengthUnit } from '../../../shared/properties/lengthUnit';
import { type Props, type WriteOptions, useLiveTimer, draftInputHandlers, writeValue, useLayerRows, EffLabel } from './EffectsKit';
import { useTranslate } from '../../lib/i18n/useTranslate';
import type { Translator } from '../../lib/i18n/localeContext';

// ─────────────── 2D & 3D transforms (layered, mirrors text-shadow) ───────────────

export const transformTypes = (translate: Translator): ReadonlyArray<SegmentedOption<TransformType>> => [
  { value: 'move', label: translate('style.transformsRow.move') },
  { value: 'scale', label: translate('style.transformsRow.scale') },
  { value: 'rotate', label: translate('style.transformsRow.rotate') },
  { value: 'skew', label: translate('style.transformsRow.skew') },
];

export const MoreIcon = centralIcon(centralMore);
export const TransformPlusIcon = centralIcon(centralAdd);

export const FilterGlyph = centralIcon(centralFilter);
const RawGlyph = centralIcon(centralCode);

// A function the panel has no controls for: its code is its label, and opening it
// shows that code, read only. It still moves, hides and removes like any layer.
const rawRow = (layer: RawLayer) => ({ preview: <RawGlyph />, label: <CodeInline text={layer.text} language="css" /> });
const RawLayerView = ({ layer }: { readonly layer: RawLayer }) => (
  <div className="embed-editor_type-shadow-editor">
    <CodeBlock text={layer.text} language="css" className="embed-editor_raw-layer" />
  </div>
);

// The Filters / Backdrop filters row: a stack of filter functions (blur/brightness/…/
// drop-shadow) edited as one CSS `filter` value. Mirrors TransformsRow.
export function FiltersRow({ prop, label, props }: { prop: string; label: string; props: Props }) {
  const { read, busy } = props;
  const translate = useTranslate();
  const display = displayOf(read(prop));
  // Shared by Filters and Backdrop filters, so both get the eye from here.
  const rows = parseHideable(display.present ? display.value : '', ' ', parseFilters);
  const layers = rows.map((row) => row.item);
  const write = (next: Array<Hideable<FilterLayer>>, options: WriteOptions) => writeValue(prop, serializeHideable(next, ' ', serializeFilters), options, props);
  const stack = useLayerRows<FilterLayer>({ rows, blank: blankFilter, write });
  const { openIndex } = stack;
  const openLayer = openIndex === undefined ? undefined : layers[openIndex];
  return (
    <div className="embed-editor_type-shadows">
      <div className="embed-editor_bg-layers-head">
        <EffLabel label={label} prop={prop} props={props} />
        <button
          type="button"
          className="embed-editor_icon-btn"
          onClick={stack.add}
          disabled={busy}
          data-tooltip={prop === 'backdrop-filter' ? translate('style.transformsRow.addBackdropFilter') : translate('style.transformsRow.addFilter')}
          aria-label={translate('style.transformsRow.addFilter')}
        >
          <TransformPlusIcon />
        </button>
      </div>
      <LayerList
        count={layers.length}
        busy={busy}
        ariaLabel={label}
        onOpen={stack.open}
        onReorder={stack.reorder}
        onRemove={stack.remove}
        isHidden={stack.isHidden}
        onToggleHidden={stack.toggle}
        renderRow={(i) => {
          const layer = layers[i];
          if (layer === undefined) {
            throw new Error(`Filter layer ${i} is missing`);
          }
          return layer.type === 'raw' ? rawRow(layer) : { preview: <FilterGlyph />, label: filterLabel(layer, translate) };
        }}
      />
      {openIndex !== undefined && stack.anchorElement && openLayer ? (
        <LayerPopover anchorEl={stack.anchorElement} ariaLabel={label} onClose={stack.close}>
          {openLayer.type === 'raw' ? (
            <RawLayerView layer={openLayer} />
          ) : (
            <FilterEditor filter={openLayer} busy={busy} onChange={(next, live) => stack.update(openIndex, { live }, () => next)} />
          )}
        </LayerPopover>
      ) : undefined}
    </div>
  );
}

// Per-type slider config: the unit the slider re-attaches, its coarse range (in value
// units), and how many slider steps map to one unit. The slider is integer-only, so
// `scale` (0–2) runs in hundredths for sub-integer precision; the number field always
// allows a precise value outside the range.
export const AXIS_CONFIG: Record<TransformType, { unit: string; min: number; max: number; steps: number }> = {
  // Move is in rem unless the value itself says otherwise — `steps` is how many
  // slider notches make one unit, so 100 gives hundredths of a rem across a
  // range wide enough to push something off its own width.
  move: { unit: 'rem', min: -20, max: 20, steps: 100 },
  scale: { unit: '', min: 0, max: 2, steps: 100 },
  rotate: { unit: 'deg', min: -180, max: 180, steps: 1 },
  skew: { unit: 'deg', min: -90, max: 90, steps: 1 },
};

// The axis config a project uses: in a rem project a move slider notches in whole
// pixels (rootFontPx notches per rem, 0.0625rem at a 16px root), not hundredths of a rem.
export function projectAxisConfig(type: TransformType, lengthUnit: LengthUnit): { unit: string; min: number; max: number; steps: number } {
  const config = AXIS_CONFIG[type];
  if (lengthUnit.kind === 'rem' && config.unit === 'rem') {
    return { ...config, steps: lengthUnit.rootFontPx };
  }
  return config;
}

// An axis value in the unit the project writes: a px move reads as its rem in a rem project.
export function projectAxis(parsed: { num: number; unit: string } | undefined, lengthUnit: LengthUnit): { num: number; unit: string } | undefined {
  if (parsed === undefined) {
    return undefined;
  }
  const written = projectLength(parsed.num, parsed.unit, lengthUnit);
  return { num: written.amount, unit: written.unit };
}

// Split "10px" / "1.5" / "45deg" into number + unit (bare number → the type's default
// unit); undefined for var()/calc()/… so the slider disables but the field stays editable.
export function parseAxis(value: string, fallbackUnit: string): { num: number; unit: string } | undefined {
  const match = value.trim().match(/^(-?\d*\.?\d+)\s*([a-z%]*)$/i);
  if (!match) {
    return undefined;
  }
  // `none` isn't a real axis unit — never re-attach it (that's what produces `1none`).
  const unit = match[2] ?? '';
  const raw = unit.toLowerCase() === 'none' ? '' : unit;
  return { num: parseFloat(match[1] ?? ''), unit: raw || fallbackUnit };
}

// One transform axis (X / Y / Z): a coarse drag slider beside a precise number field,
// mirroring text-shadow's ShadowLength. The slider drives the numeric part and re-attaches
// the value's unit; the field holds the full value (e.g. `10px`) so var()/calc() and any
// unit survive.
export interface AxisInputProps {
  type: TransformType;
  label: 'X' | 'Y' | 'Z';
  value: string;
  placeholder: string;
  busy: boolean;
  /** Per-frame during a slider drag (before the throttled onLive) — lets a linked pair
   *  mirror this axis smoothly, not just on the throttled write. */
  onPreview?: (value: string) => void;
  onLive: (value: string) => void;
  onCommit: (value: string) => void;
}
export function AxisInput(props: AxisInputProps) {
  const { type, label, value, placeholder, busy, onPreview, onLive, onCommit } = props;
  const translate = useTranslate();
  const lengthUnit = useLengthUnit();
  const config = projectAxisConfig(type, lengthUnit);
  const parsed = projectAxis(parseAxis(value, config.unit), lengthUnit);
  const unit = parsed?.unit ?? config.unit;
  const fmt = (slider: number): string => `${Number((slider / config.steps).toFixed(4))}${unit}`;
  const { draft, setDraft, focused } = useExternalDraft(value);
  const field = useAxisField({
    draft,
    setDraft,
    focused,
    placeholder,
    busy,
    onPreview,
    onLive,
    onCommit,
  });
  return (
    <div className="embed-editor_size-row">
      <span className="embed-editor_size-label embed-editor_bg-caption embed-editor_transform-axis" aria-hidden="true">
        {transformAxisIcon(type, label === 'X' ? 'x' : label === 'Y' ? 'y' : 'z')}
      </span>
      <div className="embed-editor_shadow-field">
        <DragSlider
          value={Math.round((parsed?.num ?? 0) * config.steps)}
          min={config.min * config.steps}
          max={config.max * config.steps}
          disabled={busy || !parsed}
          ariaLabel={label}
          onPreview={(slider) => {
            const formatted = fmt(slider);
            if (!focused.current) {
              setDraft(formatted);
            }
            onPreview?.(formatted);
          }}
          onInput={(slider) => onLive(fmt(slider))}
          onCommit={(slider) => onCommit(fmt(slider))}
        />
        {/* The same wrapper every single-value field in the panel uses: a
            var() in the axis reads as a chip, a calc() around one tokenises
            like the custom value editor, and the dot picks or swaps the
            variable. Without it the axis was the one field that showed
            `var(--_offset)` as bare text. */}
        <VariableConnect
          code
          ariaLabel={translate('style.transformsRow.connect', { name: label })}
          disabled={busy}
          className="is-fill"
          prop="transform"
          onPick={(binding) => onCommit(binding)}
        >
          <input
            {...field.scrub.input}
            className="u-input embed-editor_size-input embed-editor_shadow-num"
            value={draft}
            {...field.handlers}
            disabled={busy}
            spellCheck={false}
            placeholder={placeholder}
            aria-label={label}
          />
        </VariableConnect>
      </div>
    </div>
  );
}

// The axis field's typing behavior: live writes 100ms after typing stops (undelayed for
// the scrub, which also previews every frame), commit on blur (an empty field commits
// the placeholder), and ↑/↓ stepping. The handlers spread after the scrub's.
export function useAxisField({
  draft,
  setDraft,
  focused,
  placeholder,
  busy,
  onPreview,
  onLive,
  onCommit,
}: {
  draft: string;
  setDraft: (draft: string) => void;
  focused: React.MutableRefObject<boolean>;
  placeholder: string;
  busy: boolean;
  onPreview: ((value: string) => void) | undefined;
  onLive: (value: string) => void;
  onCommit: (value: string) => void;
}) {
  const liveNow = (text: string) => {
    const trimmed = text.trim();
    if (trimmed) {
      onLive(trimmed);
    }
  };
  const { live, cancel } = useLiveTimer(liveNow);
  const commit = (text = draft) => {
    onCommit(text.trim() || placeholder);
  };
  const previewScrub = (text: string) => {
    setDraft(text);
    onPreview?.(text);
  };
  const commitScrub = (text: string) => {
    setDraft(text);
    commit(text);
  };
  const scrub = useScrub({
    value: draft,
    disabled: busy,
    onPreview: previewScrub,
    onInput: liveNow,
    onCommit: commitScrub,
  });
  const handlers = draftInputHandlers({ focusedRef: focused, setDraft, live, cancel, commit });
  return { scrub, handlers };
}

// The per-layer editor: a Type toggle (Move/Scale/Rotate/Skew) + X/Y/Z fields (Z is
// hidden for Skew, which is 2D). Switching Type resets the axes to that type's identity.
export function TransformEditor({ layer, busy, onChange }: { layer: Transform; busy: boolean; onChange: (patch: TransformPatch, live: boolean) => void }) {
  const translate = useTranslate();
  const placeholder = IDENTITY[layer.type];
  // Scale defaults to linked X & Y (uniform scale, like Webflow); the lock toggles it.
  const [locked, setLocked] = useState(true);
  const linkXY = layer.type === 'scale' && locked;
  const { values, bump } = useAxisValues(layer);
  // An axis field's handlers, given the patch one of its edits makes.
  const emit = (patch: TransformPatch, options: WriteOptions) => {
    bump(patch);
    onChange(patch, options.live);
  };
  const handlersFor = (patchOf: (value: string) => TransformPatch) => ({
    onPreview: (value: string) => bump(patchOf(value)),
    onLive: (value: string) => emit(patchOf(value), { live: true }),
    onCommit: (value: string) => emit(patchOf(value), { live: false }),
  });
  const axes = axisFields({ values, linkXY, handlersFor });
  const retype = (type: TransformType) => emit(retypeTransform(type), { live: false });
  const shared = { placeholder, busy };
  return (
    <div className="embed-editor_type-shadow-editor">
      <div className="embed-editor_size-row">
        <span className="embed-editor_size-label embed-editor_bg-caption">{translate('style.transformsRow.type')}</span>
        <SegmentedControl value={layer.type} options={transformTypes(translate)} onChange={retype} ariaLabel={translate('style.transformsRow.transformType')} />
      </div>
      {layer.type === 'scale' ? (
        <div className="embed-editor_transform-lock-group">
          <div className="embed-editor_transform-lock-rows">
            <AxisInput type="scale" label="X" {...shared} {...axes.x} />
            <AxisInput type="scale" label="Y" {...shared} {...axes.y} />
          </div>
          <ScaleLock locked={locked} busy={busy} onToggle={() => setLocked((wasLocked) => !wasLocked)} />
        </div>
      ) : (
        <>
          <AxisInput type={layer.type} label="X" {...shared} {...axes.x} />
          <AxisInput type={layer.type} label="Y" {...shared} {...axes.y} />
        </>
      )}
      {!hasZ(layer.type) ? undefined : layer.type === 'scale' ? (
        // Z reserves the same right gutter the lock button occupies, so its slider +
        // number field line up with X and Y.
        <div className="embed-editor_transform-lock-group">
          <div className="embed-editor_transform-lock-rows">
            <AxisInput type="scale" label="Z" {...shared} {...axes.z} />
          </div>
          <span className="embed-editor_transform-lock-spacer" aria-hidden="true" />
        </div>
      ) : (
        <AxisInput type={layer.type} label="Z" {...shared} {...axes.z} />
      )}
    </div>
  );
}

// One axis edit → the axes it actually drives (X and Y move together when linked).
export function axisFields({
  values,
  linkXY,
  handlersFor,
}: {
  values: { x: string; y: string; z: string };
  linkXY: boolean;
  handlersFor: (patchOf: (value: string) => TransformPatch) => Omit<AxisField, 'value'>;
}): AxisFields {
  const xPatch = (value: string): TransformPatch => (linkXY ? { x: value, y: value } : { x: value });
  const yPatch = (value: string): TransformPatch => (linkXY ? { x: value, y: value } : { y: value });
  return {
    x: { value: values.x, ...handlersFor(xPatch) },
    y: { value: values.y, ...handlersFor(yPatch) },
    z: { value: values.z, ...handlersFor((value) => ({ z: value })) },
  };
}

// One axis field's value and the handlers its edits call.
export interface AxisField {
  value: string;
  onPreview: (value: string) => void;
  onLive: (value: string) => void;
  onCommit: (value: string) => void;
}
export type AxisFields = Record<'x' | 'y' | 'z', AxisField>;

// Optimistic axis values so a LINKED drag moves BOTH sliders together, every frame. A
// live/preview write previews to the canvas but doesn't refresh the read model `layer`
// derives from, so the partner slider (driven by its value prop) would otherwise sit
// still until release. Every edit is mirrored here (`bump`) and these feed the fields.
export function useAxisValues(layer: Transform) {
  const [values, setValues] = useState<{ x: string; y: string; z: string }>({
    x: layer.x,
    y: layer.y,
    z: layer.z,
  });
  useEffect(() => {
    setValues({ x: layer.x, y: layer.y, z: layer.z });
  }, [layer.x, layer.y, layer.z]);
  const bump = (patch: TransformPatch) =>
    setValues((current) => {
      const next = { ...current, ...patch };
      return { x: next.x, y: next.y, z: next.z };
    });
  return { values, bump };
}

export function ScaleLock({ locked, busy, onToggle }: { locked: boolean; busy: boolean; onToggle: () => void }) {
  const translate = useTranslate();
  return (
    <button
      type="button"
      className={`embed-editor_transform-lock ${locked ? 'is-locked' : ''}`}
      onClick={onToggle}
      disabled={busy}
      aria-pressed={locked}
      data-tooltip={locked ? translate('style.transformsRow.unlinkXY') : translate('style.transformsRow.linkXY')}
      aria-label={locked ? translate('style.transformsRow.unlinkXYAria') : translate('style.transformsRow.linkXYAria')}
    >
      {locked ? <LockIcon /> : <UnlockIcon />}
    </button>
  );
}

// The transform stack: header + add, a reorderable/removable layer list, and the
// per-layer editor in a popup — the same layer + component functionality as text-shadow.
export function TransformsRow({ props }: { props: Props }) {
  const { read, busy, setProp, clearProp } = props;
  const translate = useTranslate();
  const display = displayOf(read('transform'));
  // A self perspective lives in this same value, as a perspective() function,
  // and parseTransforms drops every function it doesn't recognise — so lift it
  // out before the layers are read and put it back in front on the way out, or
  // it vanishes the next time any layer is touched. See lib/transform-settings.
  const { distance: selfPerspective, rest } = takeSelfPerspective(display.present ? display.value : '');
  // Rows rather than bare layers: a hidden one is still in the list and still
  // in the CSS, commented out (see lib/hideable.ts).
  const rows = parseHideable(rest, ' ', parseTransforms);
  const layers = rows.map((row) => row.item);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const settingsRef = useRef<HTMLButtonElement>(null);
  const put = (next: Array<Hideable<TransformLayer>>, distance: string, options: WriteOptions) => {
    const value = withSelfPerspective(serializeHideable(next, ' ', serializeTransforms), distance);
    writeValue('transform', value, options, props);
  };
  const write = (next: Array<Hideable<TransformLayer>>, options: WriteOptions) => put(next, selfPerspective, options);
  const stack = useLayerRows<TransformLayer>({ rows, blank: blankTransform, write });
  const { openIndex } = stack;
  const openLayer = openIndex === undefined ? undefined : layers[openIndex];
  return (
    <div className="embed-editor_type-shadows">
      <TransformsHead
        props={props}
        settingsOpen={settingsOpen}
        settingsRef={settingsRef}
        onToggleSettings={() => setSettingsOpen((wasOpen) => !wasOpen)}
        onAdd={stack.add}
      />
      <LayerList
        count={layers.length}
        busy={busy}
        ariaLabel={translate('style.transformsRow.transforms')}
        onOpen={stack.open}
        onReorder={stack.reorder}
        onRemove={stack.remove}
        isHidden={stack.isHidden}
        onToggleHidden={stack.toggle}
        renderRow={(i) => transformRow(layers, i, translate)}
      />
      {openIndex !== undefined && stack.anchorElement && openLayer ? (
        <LayerPopover anchorEl={stack.anchorElement} ariaLabel={translate('style.transformsRow.transform')} onClose={stack.close}>
          {openLayer.type === 'raw' ? (
            <RawLayerView layer={openLayer} />
          ) : (
            <TransformEditor
              layer={openLayer}
              busy={busy}
              onChange={(patch, live) => stack.update(openIndex, { live }, (item) => (item.type === 'raw' ? item : { ...item, ...patch }))}
            />
          )}
        </LayerPopover>
      ) : undefined}
      {settingsOpen && settingsRef.current ? (
        <LayerPopover anchorEl={settingsRef.current} ariaLabel={translate('style.transformsRow.transformSettings')} onClose={() => setSettingsOpen(false)}>
          <TransformSettings
            read={read}
            busy={busy}
            setProp={setProp}
            clearProp={clearProp}
            selfPerspective={selfPerspective}
            onSelfPerspective={(distance, live) => put(rows, distance, { live })}
          />
        </LayerPopover>
      ) : undefined}
    </div>
  );
}

// A row of the transform list: its type's glyph and its label.
export function transformRow(layers: readonly TransformLayer[], i: number, translate: Translator) {
  const layer = layers[i];
  if (layer === undefined) {
    throw new Error(`Transform layer ${i} is missing`);
  }
  return layer.type === 'raw' ? rawRow(layer) : { preview: transformTypeIcon(layer.type), label: transformLabel(layer, translate) };
}

// The transforms header: the label, the settings (⋯) toggle, and add.
export function TransformsHead({
  props,
  settingsOpen,
  settingsRef,
  onToggleSettings,
  onAdd,
}: {
  props: Props;
  settingsOpen: boolean;
  settingsRef: React.RefObject<HTMLButtonElement>;
  onToggleSettings: () => void;
  onAdd: () => void;
}) {
  const { busy } = props;
  const translate = useTranslate();
  return (
    <div className="embed-editor_bg-layers-head">
      <EffLabel label={translate('style.transformsRow.transforms2d3d')} prop="transform" props={props} />
      <div className="embed-editor_bg-layers-actions">
        <button
          type="button"
          ref={settingsRef}
          className={`embed-editor_icon-btn ${settingsOpen ? 'is-active' : ''}`}
          onClick={onToggleSettings}
          disabled={busy}
          data-tooltip={translate('style.transformsRow.transformSettings')}
          aria-label={translate('style.transformsRow.transformSettings')}
          aria-expanded={settingsOpen}
        >
          <MoreIcon />
        </button>
        <button
          type="button"
          className="embed-editor_icon-btn"
          onClick={onAdd}
          disabled={busy}
          data-tooltip={translate('style.transformsRow.addTransform')}
          aria-label={translate('style.transformsRow.addTransform')}
        >
          <TransformPlusIcon />
        </button>
      </div>
    </div>
  );
}
