import { useState } from 'react';
import { layerPreviewStyle, useResolvedCustomProperties } from './GradientCode';
import { VariableSelect, variableIn } from './KeywordConnect';
import { RatioOtherInput } from './AspectRatioField';
import { blankLayer, layerLabel, parseLayers, serializeLayers, splitBackgroundShorthand, splitTopLevelCommas, type BgLayer } from './model/background';
import LayerList from './LayerList';
import { PlusIcon } from './components/MenuParts';
import { openAfterRemoval } from './model/fieldHooks';
import { displayOf } from './model/styleDisplay';
import ImportantMark from './components/ImportantMark';
import { type Props, BgLabel, BgField, LayerEditorModal } from './BackgroundKit';
import { imageUrlOf, assetSourceCandidates, FallbackImg } from './BackgroundLayerFields';
import { LayerEditor } from './BackgroundLayerEditor';
import { useTranslate } from '../../lib/i18n/useTranslate';
import type { Translator } from '../../lib/i18n/localeContext';
import { useHoverPreview } from './connectFieldHelpers';

// The Backgrounds section — Webflow parity. `background` is a stack of layers
// (images + gradients) painted over a single background-color. The layer list
// reorders / adds / removes / edits layers; each layer edit re-serializes the
// five comma-separated longhands (see lib/background). Color and Clipping are
// single-value controls. Everything is driven by the resolved model (blue when
// the picked selector sets it, orange via another selector, clear menu, etc.).
//
// Deferred (still editable as raw text where relevant): the asset picker for
// images and a visual gradient editor — a layer's value is edited as its CSS.

// ─────────────────────────── Section ───────────────────────────

const TRANSPARENT_KEYWORD = 'transparent'; // i18n-ignore: the CSS keyword shown as the empty color.

export default function BackgroundSection(props: Props) {
  const { read, busy, clearProp, onProvenance, onSelectSelector } = props;
  const translate = useTranslate();
  const layerWriters = keepingImportant(props);
  const stack = useLayerStack({ ...props, ...layerWriters });
  const { layers, applyLayers, openLayer, setOpenLayer } = stack;
  // The layers come from the `background` shorthand when no `background-image`
  // is set (useLayerStack), so the label does too: `.divider::before { background:
  // radial-gradient(…) }` set the layers and left "Image & gradient" unlit.
  const labelProp = layerSourceProp(read);
  return (
    <div className="embed-editor_size embed-editor_background">
      {/* Image & gradient — the layer stack (top layer first). */}
      <div className="embed-editor_bg-layers-head">
        <BgLabel
          label={translate('style.backgroundSection.imageAndGradient')}
          prop={labelProp}
          d={displayOf(read(labelProp))}
          contributors={read(labelProp)?.contributors ?? []}
          busy={busy}
          onClear={() => applyLayers([])}
          onProvenance={onProvenance}
          onSelectSelector={onSelectSelector}
        />
        <button
          type="button"
          className="embed-editor_icon-btn"
          onClick={stack.addLayer}
          disabled={busy}
          data-tooltip={translate('style.backgroundSection.addLayer')}
          aria-label={translate('style.backgroundSection.addBackgroundLayer')}
        >
          <PlusIcon />
        </button>
      </div>

      <LayerList
        count={layers.length}
        busy={busy}
        ariaLabel={translate('style.backgroundSection.backgroundLayers')}
        onOpen={(i) => setOpenLayer((current) => (current === i ? undefined : i))}
        onReorder={stack.reorder}
        onRemove={stack.removeLayer}
        renderRow={(i) => layerRow(layers, i, translate)}
      />

      {openLayer !== undefined && layers[openLayer] ? (
        <LayerEditorModal onClose={() => setOpenLayer(undefined)}>
          <LayerEditor
            layers={layers}
            index={openLayer}
            busy={busy}
            setProp={layerWriters.setProp}
            clearProp={clearProp}
            liveSetProp={layerWriters.liveSetProp}
            applyLayers={applyLayers}
          />
        </LayerEditorModal>
      ) : undefined}

      {/* Colour — painted behind every layer. */}
      <div className="embed-editor_size-row">
        <BgField
          {...props}
          prop="background-color"
          label={translate('style.backgroundSection.color')}
          placeholder={TRANSPARENT_KEYWORD}
          swatchLabel={translate('style.backgroundSection.backgroundColor')}
        />
      </div>

      <ClippingRow {...props} />
    </div>
  );
}

// The writers the layer list and its editor use. A layer has no text to delete
// `!important` from, so a write keeps the flag the longhand shows, or, while the
// layers still come from the `background` shorthand, the shorthand's.
function keepingImportant({ read, setProp, liveSetProp }: Props): Pick<Props, 'setProp' | 'liveSetProp'> {
  const fromShorthand = layerSourceProp(read) === 'background';
  const flagged = (prop: string): boolean => displayOf(read(prop)).important || (fromShorthand && displayOf(read('background')).important);
  return {
    setProp: (prop, value, important) => setProp(prop, value, important || flagged(prop)),
    liveSetProp: (prop, value, important) => liveSetProp(prop, value, important || flagged(prop)),
  };
}

// Clipping — background-clip. "None" writes border-box explicitly.
function ClippingRow(props: Props) {
  // A hover-scrub is a look, never a write: the option under the pointer shows on the canvas alone.
  const hoverPreview = useHoverPreview();
  const { read, busy, setProp, clearProp, liveSetProp } = props;
  const translate = useTranslate();
  const clipDisplay = displayOf(read('background-clip'));
  // A variable has no row in the list: the chip field stands in for the label.
  const clipVariable = clipDisplay.present && variableIn(clipDisplay.value) !== undefined;
  const clip = clipDisplay.present ? clipDisplay.value.trim() : 'border-box';
  return (
    <div className="embed-editor_size-row">
      <BgLabel
        label={translate('style.backgroundSection.clipping')}
        prop="background-clip"
        d={clipDisplay}
        contributors={read('background-clip')?.contributors ?? []}
        busy={busy}
        onClear={() => clearProp('background-clip')}
        onProvenance={props.onProvenance}
        onSelectSelector={props.onSelectSelector}
      />
      {/* No custom field: a flagged value is marked, and picks keep the flag. */}
      <ImportantMark important={clipDisplay.important}>
        <VariableSelect
          prop="background-clip"
          rawValue={clipDisplay.present ? clipDisplay.value : ''}
          onVariable={(binding) => setProp('background-clip', binding, clipDisplay.important)}
          customInput={
            clipVariable ? (
              <RatioOtherInput
                value={clipDisplay.value}
                busy={busy}
                prop="background-clip"
                ariaLabel={translate('style.backgroundSection.backgroundClipping')}
                onCommit={(value, important) => setProp('background-clip', value, important || clipDisplay.important)}
                onLiveCommit={(value, important) => liveSetProp('background-clip', value, important || clipDisplay.important)}
                onClear={() => clearProp('background-clip')}
              />
            ) : undefined
          }
          value={clip}
          options={clipOptions(translate)}
          onChange={(next) => setProp('background-clip', next, clipDisplay.important)}
          onPreview={(next) => hoverPreview('background-clip', next ?? undefined, clipDisplay.important)}
          ariaLabel={translate('style.backgroundSection.backgroundClipping')}
          disabled={busy}
        />
      </ImportantMark>
    </div>
  );
}

export const clipOptions = (translate: Translator) => [
  { value: 'border-box', label: translate('style.backgroundSection.clipNone') },
  { value: 'padding-box', label: translate('style.backgroundSection.clipPadding') },
  { value: 'content-box', label: translate('style.backgroundSection.clipContent') },
  { value: 'text', label: translate('style.backgroundSection.clipText') },
];

/** The property the layer stack is read from: `background-image`, or the
 *  `background` shorthand when only that sets the layers (as useLayerStack). */
export function layerSourceProp(read: Props['read']): 'background-image' | 'background' {
  const image = displayOf(read('background-image'));
  if (image.present && image.value.trim() !== '' && image.value.trim().toLowerCase() !== 'none') {
    return 'background-image';
  }
  return displayOf(read('background')).present ? 'background' : 'background-image';
}

// A row of the layer list: its thumbnail and its label.
export function layerRow(layers: BgLayer[], i: number, translate: Translator) {
  const layer = layers[i];
  if (layer === undefined) {
    throw new Error(`Background layer ${i} is missing`);
  }
  return { preview: <LayerPreview layer={layer} />, label: layerLabel(layer.image, translate) };
}

// A layer's thumbnail in the list.
function LayerPreview({ layer }: { layer: BgLayer }) {
  const url = imageUrlOf(layer.image);
  // A gradient is CSS this window paints, with the variables it reads filled in
  // from the selected element (this document defines none of them, so a
  // `var(--divider-size)` gradient painted nothing), at the layer's own size
  // and tiling when it has them.
  const values = useResolvedCustomProperties([layer.image, layer.size, layer.position]);
  if (!url) {
    return (
      <span
        className="embed-editor_bg-layer-preview"
        style={{ backgroundSize: 'cover', backgroundPosition: 'center', ...layerPreviewStyle(layer, values) }}
        aria-hidden="true"
      />
    );
  }
  // An image comes off disk, and through an <img> rather than a CSS
  // background — the file can be reached by more than one url scheme
  // and only an element can try the next one when the first does not
  // load. A background that fails just paints nothing, with no way to
  // tell that from an image that is genuinely blank.
  return (
    <span className="embed-editor_bg-layer-preview is-image" aria-hidden="true">
      <FallbackImg srcs={assetSourceCandidates(url)} />
    </span>
  );
}

// The layer stack, which layer's editor is open, and the edits that write the stack
// back to the longhands.
function useLayerStack({ read, setProp, clearProp }: Props) {
  const valueOf = (prop: string) => displayOf(read(prop)).value;

  // Prefer the individual longhands; if the background is set via the `background`
  // SHORTHAND (Webflow emits it that way after adding a colour-overlay layer), fall
  // back to parsing that so the layers still load. Editing then migrates to
  // longhands (the shorthand is cleared) so writes are unambiguous.
  const rawImage = valueOf('background-image').trim();
  const shorthand = valueOf('background').trim();
  const fromShorthand = (!rawImage || rawImage.toLowerCase() === 'none') && !!shorthand;
  // What a var() in the shorthand holds says whether it is a layer or the colour.
  const variables = useResolvedCustomProperties([fromShorthand ? shorthand : '']);
  const longhands = fromShorthand
    ? splitBackgroundShorthand(shorthand, variables)
    : {
        image: valueOf('background-image'),
        size: valueOf('background-size'),
        position: valueOf('background-position'),
        repeat: valueOf('background-repeat'),
        attachment: valueOf('background-attachment'),
        origin: '',
        clip: '',
        color: '',
      };
  const boxes = {
    origin: boxSource(read, 'background-origin', longhands.origin),
    clip: boxSource(read, 'background-clip', longhands.clip),
  };
  const layers = parseLayers({ ...longhands, origin: boxes.origin.list, clip: boxes.clip.list });

  // When sourced from the shorthand, replace it: clear `background` and preserve its
  // colour into background-color.
  const applyLayers = (next: BgLayer[]) => {
    writeLonghands(next, boxes, { read, setProp, clearProp, keepOwn: fromShorthand });
    if (fromShorthand) {
      clearProp('background');
      if (longhands.color && !valueOf('background-color').trim()) {
        setProp('background-color', longhands.color, false);
      }
    }
  };

  const [openLayer, setOpenLayer] = useState<number | undefined>(undefined);
  const addLayer = () => {
    // Default a new layer to an image (Webflow parity) — switch to a gradient via Type.
    applyLayers([blankLayer('image'), ...layers]);
    setOpenLayer(0);
  };
  const removeLayer = (index: number) => {
    applyLayers(layers.filter((_, i) => i !== index));
    setOpenLayer((current) => openAfterRemoval(current, index));
  };
  const reorder = (from: number, to: number) => {
    if (from === to) {
      return;
    }
    const next = [...layers];
    const [moved] = next.splice(from, 1);
    if (moved === undefined) {
      return;
    }
    next.splice(to, 0, moved);
    applyLayers(next);
    setOpenLayer((current) => (current === from ? to : current));
  };
  return { layers, applyLayers, openLayer, setOpenLayer, addLayer, removeLayer, reorder };
}

// Where a layer's box comes from. A list the picked selector declares is edited with
// its layers. One value it declares applies to every layer (`background-clip: text`):
// it is not the layers' to rewrite. With none declared, the shorthand's own boxes,
// if it says any, move to the longhand.
type BoxSource = { readonly list: string; readonly listed: boolean; readonly single: string };

function boxSource(read: Props['read'], prop: string, fromShorthand: string): BoxSource {
  const display = displayOf(read(prop));
  const own = display.present && display.isSelected ? display.value.trim() : '';
  if (own === '') {
    return { list: fromShorthand, listed: false, single: '' };
  }
  const listed = splitTopLevelCommas(own).length > 1;
  return listed ? { list: own, listed, single: '' } : { list: '', listed, single: own };
}

// Write the stack back to its longhands, but only those whose value actually
// changed on the picked selector. Each setProp/clearProp is a separate native op that
// toggles busy + re-reads from Webflow, so rewriting every longhand on every change
// flashes the panel and echoes unchanged values back to Webflow.
function writeLonghands(
  layers: BgLayer[],
  boxes: { readonly origin: BoxSource; readonly clip: BoxSource },
  { read, setProp, clearProp, keepOwn }: Pick<Props, 'read' | 'setProp' | 'clearProp'> & { readonly keepOwn: boolean },
) {
  // The value the PICKED selector itself sets for `prop` (undefined when it doesn't set
  // it — a value inherited from another selector doesn't count).
  const ownValue = (prop: string): string | undefined => {
    const display = displayOf(read(prop));
    return display.present && display.isSelected ? display.value.trim() : undefined;
  };
  const write = (prop: string, value: string) => {
    const own = ownValue(prop);
    const trimmed = value.trim();
    if (trimmed) {
      if (own !== trimmed) {
        setProp(prop, trimmed, false);
      }
    } else if (own !== undefined && !keepOwn) {
      // Beside a shorthand, a longhand the layers do not set is the author's own.
      clearProp(prop);
    }
  };
  const serialized = serializeLayers(layers);
  write('background-image', serialized.image);
  write('background-size', serialized.size);
  write('background-position', serialized.position);
  write('background-repeat', serialized.repeat);
  write('background-attachment', serialized.attachment);
  for (const key of ['origin', 'clip'] as const) {
    const source = boxes[key];
    // A box typed into a layer's code makes a single value into a list; the other layers keep that value.
    if (source.listed || layers.some((layer) => layer[key].trim())) {
      write(`background-${key}`, serializeLayers(layers.map((layer) => ({ ...layer, [key]: layer[key] || source.single })))[key]);
    }
  }
}
