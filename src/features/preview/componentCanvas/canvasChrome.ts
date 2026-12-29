// What the canvas page draws around the frames: the pannable, zoomable world, the frame labels and bodies, and a small
// script that pans, zooms, reports which frame was pressed and follows the frame the editor selected. It is text the
// generated page carries, not code the app runs, so it is written as plain browser script with no imports.
//
// Why inside the page: one page holds every frame, so the editor's ordinary canvas (one frame, one preview session)
// measures, selects and edits all of them, and the dev server renders the component once per frame in one request
// instead of one preview per frame. Panning and zooming transform the world, which the canvas measures through, so
// the outlines stay on what they outline at every zoom.
import { assert } from '../../../../shared/core/assert';
import { CANVAS_ARRANGEMENTS, CANVAS_LEVEL, CANVAS_LIMITS, DEFAULT_ARRANGEMENT } from '../../../../shared/properties/componentCanvas';

export const CHROME_LIMITS = {
  /** The size a hugging frame takes when everything its component draws is out of flow (a fixed modal or a dialog). */
  fallbackWidthPx: 960,
  fallbackHeightPx: 640,
  /** The room between a frame's blue outline and its component, in the canvas's own pixels. */
  framePaddingPx: 32,
  /** The room between a group's blue outline and what it holds (its heading at the top). */
  groupPaddingPx: 16,
  // The canvas's spacing, in its own pixels, each step clearly wider than the one inside it, so the levels read apart
  // although every box is drawn the same way: a quiet square outline and nothing painted.
  captionHeightPx: 16,
  captionGapPx: 8,
  headingHeightPx: 18,
  headingGapPx: 12,
  frameGapPx: 16,
  subgroupGapPx: 24,
  groupGapPx: 32,
  /** Where wrapped frames start a new row: the Desktop width. */
  wrapWidthPx: 1_440,
  zoomMin: 0.05,
  zoomMax: 4,
  /**
   * The largest zoom Fit chooses: a small component (a button) is fitted larger than 100% so it is not lost in the
   * canvas, never so far that it stops reading as the component it is.
   */
  fitZoomMax: 2,
  /**
   * The space Fit leaves on screen between the frames and each edge of the room beside the Frame settings card, so
   * the outlines never touch the canvas's edges. On screen, whatever the zoom.
   */
  fitMarginScreenPx: 24,
  /** Rounds Fit takes to settle a zoom and the label room that zoom needs (each round changes the layout's height). */
  fitRoundsMax: 6,
  /**
   * The zoom below which captions and headings are not drawn: the frames are then a few pixels of picture each, and room
   * for a name over every one would be most of the canvas.
   */
  labelZoomMin: 0.06,
  /** The same for the boxes of a group with a fixed height, whose labels shrink with it: 9px captions at the least. */
  labelZoomFixedMin: 0.75,
  /** On screen, the narrowest box that shows its label: narrower, the label is hidden, not cut to a letter or two. */
  labelBoxScreenPxMin: 40,
  /** On screen, how near the selected frame's right or bottom edge a press resizes it, either side of the edge. */
  resizeEdgeScreenPx: 6,
  /** On screen, how near the size a hugging frame had a drag may end and leave it hugging. */
  resizeSnapScreenPx: 6,
} as const satisfies Record<string, number>;

// A fixed side cuts off what runs past it, while the caption above the frame stays: `overflow` would cut that too. Each
// shape keeps a strip above the frame as tall as a caption is at any zoom, and clips at the fixed edges only.
const CLIP_SIDES = 'polygon(0 -100000px, 100% -100000px, 100% 100000px, 0 100000px)';
const CLIP_BOTTOM = 'polygon(-100000px -100000px, 100000px -100000px, 100000px 100%, -100000px 100%)';
const CLIP_BOTH = 'polygon(0 -100000px, 100% -100000px, 100% 100%, 0 100%)';

// A frame whose component has the whole canvas to itself: the canvas's width, as a page's, with the frame's own padding
// around it. `vw` is the preview frame's width (the width the toolbar sets), which no zoom of the canvas changes.
const PAGE_WIDTH = `calc(100vw + ${String(CHROME_LIMITS.framePaddingPx * 2)}px)`;

// A frame starts below its caption; a group's contents start below its heading, inside its padding.
const CAPTION_ROOM_PX = CHROME_LIMITS.captionHeightPx + CHROME_LIMITS.captionGapPx;
const GROUP_PADDING_TOP_PX = CHROME_LIMITS.groupPaddingPx + CHROME_LIMITS.headingHeightPx + CHROME_LIMITS.headingGapPx;

/** A box's outline at rest: quiet, so the editor's own hover and selection outlines (the same blue) stand out on it. */
const BOX_OUTLINE = 'rgba(47, 128, 255, 0.3)';

// The three levels of type, brightest first: a group's heading, a heading inside a group, a frame's caption.
const TYPE_COLORS = {
  dark: { heading: '#ededed', subheading: '#bdbdbd', caption: '#8c8c8c' },
  light: { heading: '#161616', subheading: '#404040', caption: '#6e6e6e' },
} as const;
const FONT_STACK = '-apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif';
const HEADING_FONT = `600 13px/${String(CHROME_LIMITS.headingHeightPx)}px`;
const SUBHEADING_FONT = `500 13px/${String(CHROME_LIMITS.headingHeightPx)}px`;

/**
 * The cascade layer the canvas's own rules are in (chromeStyles). Declared first, so for normal declarations it is the
 * weakest: a value the canvas gives there is a default any rule of the site's overrides (canvasContextMarkup.ts).
 */
export const CHROME_LAYER = 'stacki-canvas';

/** The message the page and the editor exchange; `canvas` names the page, so a stale page's messages are ignored. */
export const CANVAS_MESSAGE = 'stacki:component-canvas';

/**
 * The page's own styles. `surface` is the project's canvas background (shared/properties/componentCanvas.ts): the canvas
 * draws on it, and a frame with no background of its own is transparent over it. Without one, the canvas is the app's
 * grey and such a frame shows the page's background, as the component sits on in the site.
 */
export function chromeStyles(theme: 'light' | 'dark', surface?: string): string {
  const grey = canvasGrey(theme);
  const label = TYPE_COLORS[theme].caption;
  // The page is the canvas: its <html> (the canvas root, which the person selects and gives classes) is the surface, its
  // <body> the pannable, zoomable world, and in it the boxes: one per frame around its instance, and one per group
  // around the frames that share its values. Boxes are real elements the editor selects as divs; each draws its own
  // caption or heading (::before), which is not an element anyone can point at.
  //
  // The surface is the canvas Background setting when one is set (a variable the project drops falls back to the grey);
  // otherwise the script paints it with the background the site's own page shows (canvasScript sitePage). The world and
  // the boxes are scaffolding, immune to the project's CSS: every property that could move, paint or hide them is set
  // here !important, under selectors more specific than any element, universal, :where or attribute rule. A frame is
  // transparent unless a canvas Background setting paints it (inline, !important).
  //
  // In a cascade layer of its own, declared before any of the project's: for !important declarations the first layer
  // wins, over every later layer and over unlayered rules, so a project that imports its CSS into layers (Lumos does)
  // and marks a rule !important still cannot reach the scaffolding.
  const scaffold = 'html[data-stacki-ready] > body stacki-frame[data-frame]';
  const group = 'html[data-stacki-ready] > body stacki-group';
  // Every box is square, paints nothing and has a quiet blue outline at rest; hover and selection are the editor's own
  // outlines, as on any element. The widths here are for 100%; the page's script rewrites them for the zoom, so an
  // outline is as thin on screen at every zoom (frameSizes).
  const reset = `inset: auto !important; transform: none !important; box-sizing: border-box !important; max-height: none !important; min-height: 0 !important; margin: 0 !important; border: 0 !important; border-radius: 0 !important; outline: 1px solid ${BOX_OUTLINE} !important; outline-offset: -1px !important; background: transparent !important; box-shadow: none !important; filter: none !important; opacity: 1 !important; visibility: visible !important; float: none !important; overflow: visible !important;`;
  const type = `display: block !important; position: absolute !important; left: 0 !important; right: auto !important; padding: 0 !important; border: 0 !important; background: transparent !important; box-shadow: none !important; letter-spacing: 0 !important; word-spacing: 0 !important; text-transform: none !important; text-decoration: none !important; text-shadow: none !important; text-align: left !important; white-space: nowrap !important; overflow: hidden !important; text-overflow: ellipsis !important; opacity: 1 !important; transform: none !important; filter: none !important; width: auto !important; min-width: 0 !important; float: none !important; user-select: none !important; cursor: default !important; visibility: visible !important;`;
  const css = `@layer ${CHROME_LAYER} {
html[data-stacki-ready] { height: 100% !important; overflow: hidden !important; margin: 0 !important; padding: 0 !important; border: 0 !important; touch-action: none; }
${surface === undefined ? '' : `html[data-stacki-ready][data-stacki-surface] { background: ${withFallback(surface, grey)} !important; }`}
html[data-stacki-ready] > body { position: absolute !important; left: 0 !important; top: 0 !important; right: auto !important; bottom: auto !important; margin: 0 !important; padding: 64px !important; border: 0 !important; box-sizing: content-box !important; display: flex !important; flex-flow: row nowrap !important; gap: ${String(CHROME_LIMITS.frameGapPx)}px !important; align-items: flex-start !important; justify-content: flex-start !important; transform-origin: 0 0 !important; width: max-content !important; height: auto !important; min-width: 0 !important; min-height: 0 !important; max-width: none !important; max-height: none !important; overflow: visible !important; background: transparent !important; box-shadow: none !important; filter: none !important; opacity: 1 !important; float: none !important; }
html[data-stacki-ready] > body[data-flow="column"] { flex-direction: column !important; gap: ${String(CHROME_LIMITS.groupGapPx)}px !important; }
${arrangementRules()}
html[data-stacki-panning], html[data-stacki-panning] * { cursor: grabbing !important; }
html[data-stacki-resize="x"], html[data-stacki-resize="x"] * { cursor: ew-resize !important; }
html[data-stacki-resize="y"], html[data-stacki-resize="y"] * { cursor: ns-resize !important; }
html[data-stacki-resize="xy"], html[data-stacki-resize="xy"] * { cursor: nwse-resize !important; }
${group} { display: flex !important; flex-flow: row nowrap !important; align-items: flex-start !important; justify-content: flex-start !important; gap: ${String(CHROME_LIMITS.frameGapPx)}px !important; flex: 0 0 auto !important; position: relative !important; width: max-content !important; height: auto !important; max-width: none !important; min-width: 0 !important; padding: ${String(GROUP_PADDING_TOP_PX)}px ${String(CHROME_LIMITS.groupPaddingPx)}px ${String(CHROME_LIMITS.groupPaddingPx)}px !important; ${reset} }
${group}:has(> stacki-group) { gap: ${String(CHROME_LIMITS.subgroupGapPx)}px !important; }
${group}::before { content: attr(data-label) !important; ${type} top: ${String(CHROME_LIMITS.groupPaddingPx)}px !important; left: ${String(CHROME_LIMITS.groupPaddingPx)}px !important; bottom: auto !important; margin: 0 !important; max-width: calc(100% - ${String(CHROME_LIMITS.groupPaddingPx * 2)}px) !important; height: ${String(CHROME_LIMITS.headingHeightPx)}px !important; font: ${HEADING_FONT} ${FONT_STACK} !important; color: ${TYPE_COLORS[theme].heading} !important; }
${group}:not([data-depth="0"])::before { font: ${SUBHEADING_FONT} ${FONT_STACK} !important; color: ${TYPE_COLORS[theme].subheading} !important; }
${group}::after { content: none !important; }
${scaffold} { flex: 0 0 auto !important; display: block !important; position: relative !important; width: max-content !important; height: auto !important; max-width: ${PAGE_WIDTH} !important; min-width: 24px !important; padding: ${String(CHROME_LIMITS.framePaddingPx)}px !important; ${reset} transform: translate(0) !important; margin-top: ${String(CAPTION_ROOM_PX)}px !important; }
${scaffold}::before { content: attr(data-label) !important; ${type} bottom: 100% !important; top: auto !important; margin: 0 0 ${String(CHROME_LIMITS.captionGapPx)}px !important; max-width: 100% !important; height: ${String(CHROME_LIMITS.captionHeightPx)}px !important; font: 400 12px/${String(CHROME_LIMITS.captionHeightPx)}px ${FONT_STACK} !important; color: ${label} !important; }
${scaffold}::after { content: none !important; }
${scaffold}[data-captionless]::before { visibility: hidden !important; }
${scaffold}[data-captionless] { margin-top: 0 !important; }
${typeColorRules('light')}
${typeColorRules('dark')}
html[data-stacki-ready] > body stacki-frame[data-frame][data-selected]::before { color: #2f80ff !important; }
${scaffold}[data-target] { outline-color: #2f80ff !important; }
${scaffold}[data-under-tag]::before, ${group}[data-group][data-under-tag]::before, ${scaffold}[data-crowded]::before, ${group}[data-group][data-crowded]::before { visibility: hidden !important; }
${scaffold}[data-fixed-width] { max-width: none !important; container-type: inline-size !important; clip-path: ${CLIP_SIDES} !important; }
${scaffold}[data-page-width]:not([data-fixed-width]) { width: ${PAGE_WIDTH} !important; }
${scaffold}[data-fixed-height] { clip-path: ${CLIP_BOTTOM} !important; }
${scaffold}[data-fixed-width][data-fixed-height] { clip-path: ${CLIP_BOTH} !important; }
${scaffold}[data-fallback]:not([data-fixed-width]) { width: ${String(CHROME_LIMITS.fallbackWidthPx)}px !important; }
${scaffold}[data-fallback]:not([data-fixed-height]) { height: ${String(CHROME_LIMITS.fallbackHeightPx)}px !important; }
${fillRules(scaffold, group)}
}
`;
  assert(!css.includes('</'), 'The chrome styles never close their element');
  return css;
}

// Sizes. A side that is not fixed is the frame's own: as tall as its component, and as wide as it, up to the canvas's
// width. No neighbour stretches it: that left tall empty frames beside one set to Fixed 400 by 400, and Button frames
// several times as wide as their buttons (owner reports). A component that takes its width from the page rather than
// from its content (a layout) gets the canvas's width instead (canvasScript pageWidths), so its media and container
// queries answer as on a page that wide. Frames in a row share their top edge.
//
// Only a box with a fixed size is filled, since the person asked for that room: along its direction its frames share it,
// and across it they stretch to its inside, past the canvas's width where the box is wider. A frame never shrinks below
// its own size (its flex-shrink stays 0).
function fillRules(scaffold: string, group: string): string {
  const frame = 'stacki-frame[data-frame]';
  const wide = `${group}[data-fixed-width]`;
  const tall = `${group}[data-fixed-height]`;
  return [
    `${wide}, ${wide} > ${frame} { max-width: none !important; }`,
    // Side by side, they share the width equally (each from nothing, as a design tool's fill does), since a frame's own
    // width there could be its text on one line; never below the narrowest its component can be. Wrapping, each line's
    // frames fill that line.
    `${wide}:not([data-arrange]) > ${frame}:not([data-fixed-width]) { flex: 1 1 0 !important; min-width: min-content !important; }`,
    `${wide}[data-arrange="wrap"] > ${frame}:not([data-fixed-width]) { flex: 1 1 auto !important; min-width: min-content !important; }`,
    `${wide}[data-arrange="column"] > :is(${frame}, stacki-group[data-group]):not([data-fixed-width]) { align-self: stretch !important; width: auto !important; }`,
    `${tall}:not([data-arrange="column"]) > ${frame}:not([data-fixed-height]) { align-self: stretch !important; }`,
    `${tall}[data-arrange="column"] > ${frame}:not([data-fixed-height]) { flex-grow: 1 !important; }`,
    // A component that draws nothing in flow keeps its window-like width as its frame's least.
    `${scaffold}[data-fallback]:not([data-fixed-width]) { min-width: ${String(CHROME_LIMITS.fallbackWidthPx)}px !important; }`,
  ].join('\n');
}

// Each level's arrangement (canvasPage.ts), on the one element that holds that level's direct children, so no level
// reaches another's: the canvas's own on the root (data-stacki-arrange, over the page's flow), a group's on the group
// (data-arrange; none is side by side). Stacked puts what sits there in a column; wrap breaks its row at the wrap width.
function arrangementRules(): string {
  const root = (value: string): string => `html[data-stacki-ready][data-stacki-arrange="${value}"] > body`;
  const group = (value: string): string => `html[data-stacki-ready] > body stacki-group[data-arrange="${value}"]`;
  const groupPadding = CHROME_LIMITS.groupPaddingPx * 2;
  return [
    `${root('row')}, ${root('wrap')} { flex-direction: row !important; }`,
    `${root('column')} { flex-direction: column !important; }`,
    `${root('wrap')} { flex-wrap: wrap !important; max-width: ${String(CHROME_LIMITS.wrapWidthPx)}px !important; }`,
    `${group('column')} { flex-direction: column !important; }`,
    `${group('wrap')} { flex-wrap: wrap !important; max-width: ${String(CHROME_LIMITS.wrapWidthPx + groupPadding)}px !important; }`,
  ].join('\n');
}

// The type's colors over a light or a dark canvas, whatever the app's theme: the script says which it drew on.
function typeColorRules(on: 'light' | 'dark'): string {
  const colors = TYPE_COLORS[on];
  const within = `html[data-stacki-${on}] > body`;
  return [
    `${within} stacki-group[data-depth]::before { color: ${colors.subheading} !important; }`,
    `${within} stacki-group[data-depth="0"]::before { color: ${colors.heading} !important; }`,
    `${within} stacki-frame[data-frame]::before { color: ${colors.caption} !important; }`,
  ].join('\n');
}

/** The app's own canvas grey: the surface where neither a canvas Background setting nor the site's page paints one. */
export function canvasGrey(theme: 'light' | 'dark'): string {
  return theme === 'dark' ? '#1e1e1e' : '#e9e9e9';
}

// `var(--name)` with a fallback, so a variable that is gone draws the fallback; any other value unchanged.
export function withFallback(value: string, fallback: string): string {
  const reference = /^var\(\s*(--[^\s,()]+)\s*\)$/.exec(value.trim());
  return reference === null ? value : `var(${reference[1] ?? ''}, ${fallback})`;
}

/** The page's script. `id` is the canvas page's own name, checked by both ends of every message. */
export function chromeScript(id: string, theme: 'light' | 'dark' = 'dark'): string {
  assert(/^[a-f0-9-]{36}$/.test(id), 'A canvas page is named by a UUID');
  const grey = canvasGrey(theme);
  const script = `(function () {
  var ID = ${JSON.stringify(id)};
  var TYPE = ${JSON.stringify(CANVAS_MESSAGE)};
  var ZOOM_MIN = ${String(CHROME_LIMITS.zoomMin)}, ZOOM_MAX = ${String(CHROME_LIMITS.zoomMax)};
  var root = document.documentElement;
  var world = document.body;
  if (!world) return;
  var KEY = 'stacki-canvas-view:' + ID;
  var view = null;
  var restoredMoved = false;
  // What the editor has selected (useDesktopComponentCanvas.ts selectionOf) and the size of its tag on screen.
  var selected = null;
  var target = 'none';
  var selectedGroup = null;
  var tag = null;
  var space = false;
  // Until the person pans or zooms, the view keeps fitting the frames as they load and change size.
  var moved = false;
  // The part of the canvas the editor covers on its right (the frame settings popover), left out when fitting.
  var insetRight = 0;
  // Captions and headings keep their size on screen at every zoom, as a design tool's frame names do, and so does the
  // room each box keeps for its own: a caption's above a frame, a heading's inside a group's top (labelRules). A name
  // then never covers a frame or another name, and the space it takes on screen is the same at every zoom. Rooms fixed
  // in the canvas's own pixels could not hold both: zoomed out, names spilled over what the frames drew (owner reports).
  // Only heights above boxes change with the zoom, so no component is laid out again.
  try { var stored = JSON.parse(sessionStorage.getItem(KEY) || 'null'); if (stored && isFinite(stored.x) && isFinite(stored.y) && stored.scale > 0) { view = { x: stored.x, y: stored.y, scale: stored.scale }; restoredMoved = stored.moved === true; } } catch (e) {}
  function post(message) { message.type = TYPE; message.canvas = ID; try { window.parent.postMessage(message, '*'); } catch (e) {} }
  function clamp(value, low, high) { return Math.min(Math.max(value, low), high); }
  function flag(element, name, on) { if (on !== element.hasAttribute(name)) { if (on) element.setAttribute(name, ''); else element.removeAttribute(name); } }
  function apply() {
    if (!view) return;
    var transform = 'translate(' + view.x + 'px, ' + view.y + 'px) scale(' + view.scale + ')';
    if (world.style.getPropertyValue('transform') !== transform) world.style.setProperty('transform', transform, 'important');
    frameSizes(view.scale);
  }
  // Outlines and labels keep their size on screen at any zoom: both are written for the zoom, here. A label is cut short
  // at its box's width (the editor's tag over a hovered box still names it in full). The editor's tag over the selection
  // can reach over captions and headings nearby: those it covers are hidden while it does (hideUnderTag).
  var sizes = document.createElement('style');
  sizes.setAttribute('data-stacki-chrome', '');
  (document.head || root).appendChild(sizes);
  var SCAFFOLD = 'html[data-stacki-ready] > body stacki-frame[data-frame]', GROUP = 'html[data-stacki-ready] > body stacki-group';
  var LABEL_ZOOM = ${String(CHROME_LIMITS.labelZoomMin)}, FIXED_ZOOM = ${String(CHROME_LIMITS.labelZoomFixedMin)};
  // The canvas's pixels to one of a label's on screen at this zoom; zoomed out past naming anything, as at 100%.
  function unitAt(scale) { return scale >= LABEL_ZOOM ? 1 / scale : 1; }
  // The rooms and the type at a unit, for the boxes the two selectors name. The same selectors as the page's own rules
  // (chromeStyles), later in the same layer, so these win.
  function labelRules(frame, group, unit) {
    var px = function (value) { return Math.round(value * unit * 1000) / 1000 + 'px'; };
    var type = function (selector, font, line) { return selector + '::before { font-size: ' + px(font) + ' !important; line-height: ' + px(line) + ' !important; height: ' + px(line) + ' !important; }'; };
    return [
      frame + ':not([data-captionless]) { margin-top: ' + px(${String(CHROME_LIMITS.captionHeightPx + CHROME_LIMITS.captionGapPx)}) + ' !important; }',
      type(frame, 12, ${String(CHROME_LIMITS.captionHeightPx)}),
      frame + '::before { margin-bottom: ' + px(${String(CHROME_LIMITS.captionGapPx)}) + ' !important; }',
      group + ' { padding-top: calc(${String(CHROME_LIMITS.groupPaddingPx)}px + ' + px(${String(CHROME_LIMITS.headingHeightPx + CHROME_LIMITS.headingGapPx)}) + ') !important; }',
      type(group, 13, ${String(CHROME_LIMITS.headingHeightPx)}),
      type(group + ':not([data-depth="0"])', 13, ${String(CHROME_LIMITS.headingHeightPx)}),
      // A box that is not named keeps no room for a name.
      frame + '[data-unnamed]:not([data-captionless]) { margin-top: 0 !important; }',
      group + '[data-unnamed] { padding-top: ${String(CHROME_LIMITS.groupPaddingPx)}px !important; }',
    ].join(' ');
  }
  // A group with a fixed height keeps the rooms of 100%: its frames share what is left of that height, which must not
  // change with the zoom.
  function sheet(scale, unit) {
    var thin = Math.round(1000 / scale) / 1000;
    var rule = '@layer ${CHROME_LAYER} { ' + [SCAFFOLD, GROUP].map(function (box) { return box + ' { outline-width: ' + thin + 'px !important; outline-offset: ' + -thin + 'px !important; }'; }).join(' ');
    // The frames a scope choice would change, while it is pointed at: twice as strong.
    rule += ' ' + SCAFFOLD + '[data-target] { outline-width: ' + thin * 2 + 'px !important; outline-offset: ' + -thin * 2 + 'px !important; }';
    var held = GROUP + '[data-fixed-height]';
    return rule + ' ' + labelRules(SCAFFOLD, GROUP, unit) + ' ' + labelRules(held + ' stacki-frame[data-frame]', held + ' stacki-group', 1) + ' ' + labelRules(held + ' > stacki-frame[data-frame]', held, 1) + ' }';
  }
  function frameSizes(scale) {
    var rule = sheet(scale, unitAt(scale));
    if (sizes.textContent !== rule) {
      sizes.textContent = rule;
      crowd(scale);
    }
    hideUnderTag();
  }
  // The element the editor's tag sits on: the selected frame's component, its box, or a group's box.
  function tagged() {
    if (target === 'group') return document.querySelector('stacki-group[data-group="' + selectedGroup + '"]');
    var all = frames();
    for (var i = 0; i < all.length; i++) {
      if (all[i].getAttribute('data-frame') !== selected) continue;
      return target === 'box' ? all[i] : target === 'component' ? all[i].firstElementChild : null;
    }
    return null;
  }
  function held(box) { return !!box.closest('stacki-group[data-fixed-height]'); }
  // Where a box's caption or heading is on screen, cut short at the box's width: a frame's above it, a group's inside
  // its padding at the top.
  function labelRect(box, scale) {
    var bounds = box.getBoundingClientRect(), isGroup = boxKind(box) === 'group';
    var type = (held(box) ? 1 : unitAt(scale)) * scale;
    var height = (isGroup ? ${String(CHROME_LIMITS.headingHeightPx)} : ${String(CHROME_LIMITS.captionHeightPx)}) * type;
    var text = textWidth(box, isGroup ? (box.getAttribute('data-depth') === '0' ? '600 13px' : '500 13px') : '400 12px') * type;
    if (isGroup) {
      var inset = ${String(CHROME_LIMITS.groupPaddingPx)} * scale;
      return { left: bounds.left + inset, top: bounds.top + inset, right: bounds.left + inset + Math.min(text, Math.max(bounds.width - 2 * inset, 0)), bottom: bounds.top + inset + height };
    }
    var bottom = bounds.top - ${String(CHROME_LIMITS.captionGapPx)} * type;
    return { left: bounds.left, top: bottom - height, right: bounds.left + Math.min(text, bounds.width), bottom: bottom };
  }
  // A box too small on screen to name hides its label rather than cut it to a letter or two, and gives up the label's
  // room. Side by side, boxes give it up only together, so their top edges stay on one line.
  function crowd(scale) {
    var all = [].slice.call(document.querySelectorAll('stacki-frame, stacki-group'));
    all.forEach(function (box) {
      var least = held(box) ? FIXED_ZOOM : LABEL_ZOOM;
      flag(box, 'data-crowded', scale < least || box.getBoundingClientRect().width < ${String(CHROME_LIMITS.labelBoxScreenPxMin)});
    });
    var unnamed = all.map(function (box) {
      if (!box.hasAttribute('data-crowded')) return false;
      if (getComputedStyle(box.parentElement).flexDirection === 'column') return true;
      return [].every.call(box.parentElement.children, function (other) { return other.tagName !== box.tagName || other.hasAttribute('data-crowded'); });
    });
    all.forEach(function (box, index) { flag(box, 'data-unnamed', unnamed[index]); });
  }
  function hideUnderTag() {
    var anchor = tag && view ? tagged() : null;
    var cover = null;
    if (anchor) {
      var at = anchor.getBoundingClientRect();
      var top = tag.inside ? at.top : at.top - tag.height;
      cover = { left: at.left - 1, top: top - 1, right: at.left + tag.width + 1, bottom: top + tag.height + 1 };
    }
    var all = document.querySelectorAll('stacki-frame, stacki-group');
    for (var i = 0; i < all.length; i++) {
      var label = cover ? labelRect(all[i], view.scale) : null;
      flag(all[i], 'data-under-tag', !!label && label.left < cover.right && cover.left < label.right && label.top < cover.bottom && cover.top < label.bottom);
    }
  }
  function remember() { try { sessionStorage.setItem(KEY, JSON.stringify({ x: view.x, y: view.y, scale: view.scale, moved: moved })); } catch (e) {} post({ event: 'view', scale: view.scale }); }
  function set(next) { view = next; apply(); remember(); }
  // What the layout is with the labels' rooms at a unit, read and put back.
  function atUnit(unit, read) {
    var kept = sizes.textContent;
    sizes.textContent = sheet(view ? view.scale : 1, unit);
    var result = read();
    sizes.textContent = kept;
    return result;
  }
  // What the layout is with every box named, whatever the zoom it is at now hides (crowd), read and put back. Fit starts
  // from this and never from its own last answer: names hidden just under LABEL_ZOOM leave room for a zoom just over it,
  // where they are drawn again and no longer fit, so the canvas went between the two on every frame.
  function named(read) {
    var hidden = [].slice.call(document.querySelectorAll('stacki-frame[data-unnamed], stacki-group[data-unnamed]'));
    hidden.forEach(function (box) { flag(box, 'data-unnamed', false); });
    var result = read();
    hidden.forEach(function (box) { flag(box, 'data-unnamed', true); });
    return result;
  }
  // The largest zoom at which the frames fit the part of the canvas the popover leaves, centred there. A label takes the
  // same room on screen at every zoom, so what is drawn at zoom s is s times the boxes plus a fixed part for the labels:
  // read at two label units, that fixed part gives the zoom outright, and a few rounds settle rows whose tallest box
  // changes. Where the names alone would not fit, the frames are fitted without them.
  //
  // It fits what is drawn, not the world's own box: the world keeps padding around the frames, and a wrapped row leaves
  // it as wide as the wrap width however short its rows end, so fitting the world left the frames small and off to one
  // side (owner report: a Button wrapped at 64%, empty space beside it).
  function fit() {
    var boxWidth = window.innerWidth, boxHeight = window.innerHeight;
    var margin = ${String(CHROME_LIMITS.fitMarginScreenPx)};
    var room = Math.max(boxWidth - insetRight, boxWidth / 3);
    if (!room || !boxHeight) return;
    var roomWidth = Math.max(room - 2 * margin, 1), roomHeight = Math.max(boxHeight - 2 * margin, 1);
    var drawn = named(function () { return { one: atUnit(1, contentBox), two: atUnit(2, contentBox) }; });
    var one = drawn.one, two = drawn.two;
    if (!one || !two) return;
    var labelsWidth = two.width - one.width, labelsHeight = two.height - one.height;
    var solve = function (width, height) { return Math.min((roomWidth - labelsWidth) / width, (roomHeight - labelsHeight) / height); };
    var scale = solve(one.width - labelsWidth, one.height - labelsHeight);
    if (!(scale >= LABEL_ZOOM)) scale = Math.min(roomWidth / one.width, roomHeight / one.height, LABEL_ZOOM * 0.999);
    scale = clamp(scale, ZOOM_MIN, ${String(CHROME_LIMITS.fitZoomMax)});
    // Centred both ways in the room: the drawn box's own middle on the room's middle. The zoom is applied first, which
    // writes its rooms and hides the names too small to draw, and then what is drawn is read.
    for (var settle = 0; settle < ${String(CHROME_LIMITS.fitRoundsMax)}; settle++) {
      set({ scale: scale, x: view ? view.x : 0, y: view ? view.y : 0 });
      var box = contentBox();
      if (!box) return;
      set({ scale: scale, x: (room - box.width * scale) / 2 - box.left * scale, y: (boxHeight - box.height * scale) / 2 - box.top * scale });
      var least = Math.min(roomWidth / (box.width * scale), roomHeight / (box.height * scale));
      if (scale < LABEL_ZOOM || (least > 0.999 && (least < 1.001 || scale >= ${String(CHROME_LIMITS.fitZoomMax)}))) break;
      var next = clamp(solve(box.width - labelsWidth / scale, box.height - labelsHeight / scale), ZOOM_MIN, ${String(CHROME_LIMITS.fitZoomMax)});
      if (!(next >= LABEL_ZOOM) || Math.abs(next - scale) < 0.0005) break;
      scale = next;
    }
  }
  // The box around everything drawn on the world, in its own (unzoomed) pixels: each top-level frame or group with the
  // room kept above it for its caption (its top margin). Undefined while nothing is laid out.
  function contentBox() {
    var left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
    var children = world.children;
    for (var i = 0; i < children.length; i++) {
      var child = children[i];
      if (child.tagName !== 'STACKI-FRAME' && child.tagName !== 'STACKI-GROUP') continue;
      if (!child.offsetWidth && !child.offsetHeight) continue;
      var style = getComputedStyle(child);
      left = Math.min(left, child.offsetLeft);
      top = Math.min(top, child.offsetTop - (parseFloat(style.marginTop) || 0));
      right = Math.max(right, child.offsetLeft + child.offsetWidth);
      bottom = Math.max(bottom, child.offsetTop + child.offsetHeight);
    }
    if (!(right > left) || !(bottom > top)) {
      if (!world.offsetWidth || !world.offsetHeight) return null;
      return { left: 0, top: 0, width: world.offsetWidth, height: world.offsetHeight };
    }
    return { left: left, top: top, width: right - left, height: bottom - top };
  }
  // Zooms about a point: what is under it stays under it. The labels' rooms change with the zoom, so the point is held
  // to the frame nearest it, whose own size does not, and the view moved by whatever the rooms moved that frame.
  function zoomAt(scale, x, y) {
    moved = true;
    var next = clamp(scale, ZOOM_MIN, ZOOM_MAX), ratio = next / view.scale;
    var anchor = nearestFrame(x, y), from = anchor && anchor.getBoundingClientRect();
    var dx = from && (x - from.left) / view.scale, dy = from && (y - from.top) / view.scale;
    set({ scale: next, x: x - (x - view.x) * ratio, y: y - (y - view.y) * ratio });
    if (!anchor) return;
    var to = anchor.getBoundingClientRect();
    set({ scale: next, x: view.x + x - (to.left + dx * next), y: view.y + y - (to.top + dy * next) });
  }
  function nearestFrame(x, y) {
    var all = frames(), best = null, least = Infinity;
    for (var i = 0; i < all.length; i++) {
      var r = all[i].getBoundingClientRect();
      var away = Math.hypot(Math.max(r.left - x, 0, x - r.right), Math.max(r.top - y, 0, y - r.bottom));
      if (away < least) { least = away; best = all[i]; }
    }
    return best;
  }
  function boxOf(node) { return node && node.closest ? node.closest('stacki-frame, stacki-group') : null; }
  function frames() { return document.querySelectorAll('stacki-frame'); }
  function groups() { return document.querySelectorAll('stacki-group'); }
  var measure = document.createElement('canvas').getContext('2d');
  // Measured once per label and font: the labels' fit is weighed many times over at each zoom.
  var measured = {};
  function textWidth(element, font) {
    var text = element.getAttribute('data-label') || '', key = font + '|' + text;
    if (!(key in measured)) {
      measure.font = font + ' ${FONT_STACK}';
      measured[key] = Math.ceil(measure.measureText(text).width) + 1;
    }
    return measured[key];
  }
  // The selected frame's caption is marked while its component or its box is selected.
  function mark() {
    var all = frames();
    for (var i = 0; i < all.length; i++) {
      flag(all[i], 'data-selected', all[i].getAttribute('data-frame') === selected && (target === 'component' || target === 'box'));
    }
    hideUnderTag();
  }
  // A hugging frame whose component draws only out-of-flow boxes (a fixed modal, an absolute popover) has no size of
  // its own, so it takes a window-like size for them to fill; every other frame keeps hugging.
  function fallbacks() {
    var all = frames();
    for (var i = 0; i < all.length; i++) {
      var frame = all[i], kids = frame.children, outside = kids.length > 0;
      for (var k = 0; k < kids.length && outside; k++) {
        var position = getComputedStyle(kids[k]).position;
        outside = position === 'fixed' || position === 'absolute';
      }
      flag(frame, 'data-fallback', outside);
    }
  }
  // Whether a component takes its width from the page rather than from its content, so hugging it would draw it at a
  // width no page gives it: a block whose width is a share of its container's (Lumos's layouts and grids are 100%), a
  // query container (it has no width of its own, so hugging collapses it), or a block with nothing that gives it a width
  // (a ratio box around a picture). Everything else hugs: a button, a card, a block of text up to the canvas's width.
  // Judged from styles that no frame's width changes (and, for the last, with the frame hugging), so it cannot flip back.
  function pageSized(frame) {
    var pending = [].slice.call(frame.children);
    for (var i = 0; i < pending.length; i++) {
      var element = pending[i], style = getComputedStyle(element);
      if (style.display === 'contents') { pending.push.apply(pending, element.children); continue; }
      if (style.display === 'none' || style.position === 'absolute' || style.position === 'fixed') continue;
      var block = style.display.indexOf('inline') !== 0;
      if (block && (declaredWidth(element).indexOf('%') >= 0 || element.offsetWidth === 0)) return true;
      if (queryContainer(element)) return true;
      var inside = element.querySelectorAll('*');
      for (var k = 0; k < inside.length; k++) if (queryContainer(inside[k])) return true;
    }
    return false;
  }
  function queryContainer(element) {
    var style = getComputedStyle(element);
    if (!style.containerType || style.containerType === 'normal' || style.display.indexOf('inline') === 0) return false;
    var width = declaredWidth(element);
    return width === 'auto' || width.indexOf('%') >= 0;
  }
  // The width as the styles declare it ('auto', '100%'), which getComputedStyle would give in pixels. A browser without
  // it hugs such a block up to the canvas's width.
  function declaredWidth(element) {
    return element.computedStyleMap ? String(element.computedStyleMap().get('width') || '') : '';
  }
  // Each frame that is free to size itself takes the canvas's width or hugs; a hugging box narrower than its own caption
  // or heading is padded out to it, evenly, so a small button's frame still names it with the button in its middle.
  function pageWidths() {
    var all = [].slice.call(frames());
    all.forEach(function (frame) { flag(frame, 'data-page-width', false); });
    var paged = all.map(function (frame) { return free(frame) && !frame.hasAttribute('data-fallback') && pageSized(frame); });
    all.forEach(function (frame, index) { flag(frame, 'data-page-width', paged[index]); });
    all.forEach(function (frame, index) { fitLabel(frame, !paged[index], '400 12px', ${String(CHROME_LIMITS.framePaddingPx)}, 0); });
    [].forEach.call(groups(), function (group) {
      fitLabel(group, true, group.getAttribute('data-depth') === '0' ? '600 13px' : '500 13px', ${String(CHROME_LIMITS.groupPaddingPx)}, ${String(CHROME_LIMITS.groupPaddingPx * 2)});
    });
  }
  function free(box) { return !box.hasAttribute('data-fixed-width') && !box.parentElement.hasAttribute('data-fixed-width'); }
  // Padding wider than the box's own, by half of what its label lacks on each side. Worked out from the width inside the
  // padding, which the padding does not change, and written only when it differs, so it settles at once. 'inset' is
  // the room the label keeps from the box's sides.
  function fitLabel(box, hugs, font, padding, inset) {
    var value = '';
    if (hugs && free(box) && !box.hasAttribute('data-captionless') && !box.hasAttribute('data-fallback')) {
      var style = getComputedStyle(box);
      var inside = parseFloat(style.width) - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
      var lacking = textWidth(box, font) + inset - inside - 2 * padding;
      if (lacking > 0.5) value = padding + Math.ceil(lacking / 2) + 'px';
    }
    if (box.style.getPropertyValue('padding-left') === value) return;
    ['padding-left', 'padding-right'].forEach(function (side) {
      if (value) box.style.setProperty(side, value, 'important'); else box.style.removeProperty(side);
    });
  }
  var clear = function (color) { return !color || color === 'transparent' || /rgba\\(.*,\\s*0\\)$/.test(color); };
  // The surface where no canvas Background setting paints it: the background the site's own page shows, as a browser
  // paints a page's canvas (the root's background, else the body's), read with the canvas's own rules lifted for the
  // moment it takes; the app's grey where the site paints none. The site's styles arrive after this script and a theme
  // class on the root changes them, so it is read again as they settle. Written as a rule of the canvas's own, never as
  // a custom property the editor's variable picker would list, nor on the root's own style.
  var paint = document.createElement('style');
  paint.setAttribute('data-stacki-chrome', '');
  (document.head || root).appendChild(paint);
  function sitePage() {
    root.removeAttribute('data-stacki-ready');
    var html = getComputedStyle(root).backgroundColor, body = getComputedStyle(world).backgroundColor;
    root.setAttribute('data-stacki-ready', '');
    return !clear(html) ? html : !clear(body) ? body : ${JSON.stringify(grey)};
  }
  root.setAttribute('data-stacki-ready', '');
  function pageBackground() {
    var rule = root.hasAttribute('data-stacki-surface') ? '' : '@layer ${CHROME_LAYER} { html[data-stacki-ready] { background: ' + sitePage() + ' !important; } }';
    if (paint.textContent !== rule) paint.textContent = rule;
  }
  // Captions stay legible on any canvas color: dark on a light canvas, light on a dark one.
  function labelColor() {
    var match = /rgba?\\(([^)]+)\\)/.exec(getComputedStyle(root).backgroundColor || '');
    var parts = match ? match[1].split(',').map(parseFloat) : [30, 30, 30, 1];
    var alpha = parts.length > 3 ? parts[3] : 1;
    var light = alpha > 0.5 && (0.299 * parts[0] + 0.587 * parts[1] + 0.114 * parts[2]) > 150;
    flag(root, 'data-stacki-light', light);
    flag(root, 'data-stacki-dark', !light);
  }
  // Every image on the canvas loads now. A component's lazy image (Lumos's Img is lazy unless told otherwise) waits
  // for the browser to judge it near the viewport, and the canvas is a panned, zoomed world inside a root that never
  // scrolls: a frame's image could stay unloaded, its box showing only the image's placeholder fill. On a canvas every
  // frame is there to be seen, so none waits. Only the attribute on the rendered page changes, never the component.
  function eager() {
    var lazy = world.querySelectorAll('img[loading="lazy"], iframe[loading="lazy"]');
    for (var i = 0; i < lazy.length; i++) lazy[i].setAttribute('loading', 'eager');
  }
  // Each frame's size as drawn, told to the editor when it changes: a size turned Fixed starts at what the frame shows.
  var told = '';
  function tellSizes() {
    var all = frames(), shown = {}, boxes = groups(), around = {};
    for (var i = 0; i < all.length; i++) shown[all[i].getAttribute('data-frame')] = [all[i].offsetWidth, all[i].offsetHeight];
    // A group's height includes the label rooms, which follow the zoom: it is told as at 100%, the rooms a group turned
    // Fixed keeps.
    atUnit(1, function () {
      for (var g = 0; g < boxes.length; g++) around[boxes[g].getAttribute('data-group')] = [boxes[g].offsetWidth, boxes[g].offsetHeight];
    });
    var text = JSON.stringify([shown, around]);
    if (text !== told) { told = text; post({ event: 'sizes', frames: shown, groups: around }); }
  }
  var queued = false;
  function settle() { queued = false; eager(); apply(); mark(); fallbacks(); pageWidths(); pageBackground(); labelColor(); tellSizes(); if (view) relabel(); }
  // After the frames change size or place, the labels' size is chosen again for the zoom as it is.
  function relabel() { sizes.textContent = ''; frameSizes(view.scale); }
  function queue() { if (!queued) { queued = true; requestAnimationFrame(settle); } }
  // The editor patches the page in place after each edit, which can put the server's attributes back: reapply ours.
  new MutationObserver(queue).observe(world, { subtree: true, childList: true, attributes: true, attributeFilter: ['style', 'data-selected', 'class', 'loading', 'data-arrange'] });
  // The site's styles arrive in <head> after this script runs (the dev server injects them): settle again as they do.
  if (document.head) new MutationObserver(queue).observe(document.head, { childList: true });
  // An edit of the canvas root's classes changes <html> alone, in place: the page's background follows its theme. Only
  // what a theme can hang on is watched, never the attributes this script sets on the root.
  new MutationObserver(queue).observe(root, { attributes: true, attributeFilter: ['class', 'data-theme', 'data-stacki-surface', 'data-stacki-arrange'] });
  window.addEventListener('load', queue);
  window.addEventListener('wheel', function (event) {
    event.preventDefault();
    if (!view) return;
    if (event.ctrlKey || event.metaKey) {
      zoomAt(view.scale * Math.exp(-clamp(event.deltaY, -40, 40) * 0.01), event.clientX, event.clientY);
    } else {
      moved = true;
      set({ scale: view.scale, x: view.x - event.deltaX, y: view.y - event.deltaY });
    }
  }, { passive: false });
  window.addEventListener('keydown', function (event) { if (event.code === 'Space' && !event.repeat && !(event.target && event.target.isContentEditable)) space = true; }, true);
  window.addEventListener('keyup', function (event) { if (event.code === 'Space') space = false; }, true);
  // Clicks belong to the editor (it selects a box, an instance, or the root between boxes). A press on the space
  // between boxes, a middle press or one with Space held pans.
  // Resizing the selected frame from its right edge (width), bottom edge (height) or corner (both), at any zoom: the
  // frame follows the pointer at once and the editor is told each new size, once a frame; letting go tells it the size
  // to save, once; Escape puts the frame back. A side that hugged and is let go of within a few pixels of its own size
  // keeps hugging. Nothing is saved here: the editor writes the size where a typed one would go. A selected frame's box
  // and a selected group's box have these edges (a group's own size: Hug or Fixed); with the component inside a frame
  // selected, no size is offered (frameSettingsShown). Before, only a frame's box had them, so a group set to Fixed in
  // Frame settings could not be dragged at all (owner report).
  var resizing = null;
  // The other frames a drag's size reaches, by side (the editor's reach message: Frame settings' scope less the frames whose own
  // value wins there). They follow the pointer with the dragged frame, so All frames reads as all frames while the drag
  // lasts; the saved size, written once on letting go, then replaces what is drawn here.
  var reach = { kind: 'frame', width: [], height: [] };
  function reachOf(list) { return Array.isArray(list) ? list.filter(function (key) { return typeof key === 'string'; }) : []; }
  // A box's kind and key: a frame by its data-frame, a group by its data-group (a group's key can be a frame's too).
  function boxKind(box) { return box.tagName.toLowerCase() === 'stacki-group' ? 'group' : 'frame'; }
  function boxKey(box) { return box.getAttribute(boxKind(box) === 'group' ? 'data-group' : 'data-frame'); }
  function followers(box, side) {
    var kind = boxKind(box), key = boxKey(box);
    if (reach.kind !== kind) return [];
    var keys = [].concat(side !== 'y' ? reach.width : [], side !== 'x' ? reach.height : []);
    return [].filter.call(kind === 'group' ? groups() : frames(), function (other) { var own = boxKey(other); return own !== key && keys.indexOf(own) >= 0; }).map(function (other) {
      return { frame: other, key: boxKey(other), style: other.getAttribute('style') || '', fixed: { width: other.hasAttribute('data-fixed-width'), height: other.hasAttribute('data-fixed-height') } };
    });
  }
  function restore(entry) {
    entry.frame.setAttribute('style', entry.style);
    if (!entry.fixed.width) entry.frame.removeAttribute('data-fixed-width');
    if (!entry.fixed.height) entry.frame.removeAttribute('data-fixed-height');
  }
  var EDGE = ${String(CHROME_LIMITS.resizeEdgeScreenPx)}, SNAP = ${String(CHROME_LIMITS.resizeSnapScreenPx)};
  function selectedBox() {
    var all = target === 'box' ? frames() : target === 'group' ? groups() : [], key = target === 'group' ? selectedGroup : selected;
    for (var i = 0; i < all.length; i++) if (boxKey(all[i]) === key) return all[i];
    return null;
  }
  function edgeAt(x, y) {
    var frame = selectedBox();
    if (!frame || space) return null;
    var r = frame.getBoundingClientRect();
    var right = Math.abs(x - r.right) <= EDGE && y >= r.top && y <= r.bottom + EDGE;
    var bottom = Math.abs(y - r.bottom) <= EDGE && x >= r.left && x <= r.right + EDGE;
    var side = right && bottom ? 'xy' : right ? 'x' : bottom ? 'y' : null;
    return side ? { frame: frame, side: side } : null;
  }
  var ARRANGEMENTS = ${JSON.stringify(CANVAS_ARRANGEMENTS)};
  function arrange(level, value) {
    if (ARRANGEMENTS.indexOf(value) < 0) return;
    if (level === ${JSON.stringify(CANVAS_LEVEL)}) {
      var flow = world.getAttribute('data-flow') === 'column' ? 'column' : ${JSON.stringify(DEFAULT_ARRANGEMENT)};
      if (value === flow) root.removeAttribute('data-stacki-arrange'); else root.setAttribute('data-stacki-arrange', value);
      return;
    }
    var all = groups();
    for (var g = 0; g < all.length; g++) {
      if (all[g].getAttribute('data-group') !== level) continue;
      // A box around one frame lays nothing out (canvasPage.ts writes it no arrangement either).
      if (value === ${JSON.stringify(DEFAULT_ARRANGEMENT)} || all[g].children.length < 2) all[g].removeAttribute('data-arrange'); else all[g].setAttribute('data-arrange', value);
    }
  }
  function sizeOf(frame) { return { width: frame.offsetWidth, height: frame.offsetHeight }; }
  function tellResize(phase) {
    if (!resizing) return;
    var size = sizeOf(resizing.frame), message = { event: 'resize', frame: resizing.key, kind: resizing.kind, phase: phase };
    // A side let go of near the size it hugged at goes back to hugging.
    var hug = function (axis) { return phase === 'end' && resizing.hugged[axis] && Math.abs(size[axis] - resizing.start[axis]) * view.scale <= SNAP; };
    if (resizing.side !== 'y') message.width = hug('width') ? 'hug' : size.width;
    if (resizing.side !== 'x') message.height = hug('height') ? 'hug' : size.height;
    // Back to hugging, nothing may be written: the others are put back as they were.
    if (message.width === 'hug' || message.height === 'hug') resizing.others.forEach(restore);
    post(message);
  }
  function endResize(phase) {
    if (!resizing) return;
    var done = resizing;
    if (phase === 'cancel') {
      restore(done);
      done.others.forEach(restore);
      post({ event: 'resize', frame: done.key, kind: done.kind, phase: 'cancel' });
    } else {
      tellResize('end');
    }
    resizing = null;
    root.removeAttribute('data-stacki-resize');
    window.removeEventListener('pointermove', onResizeMove, true);
    window.removeEventListener('pointerup', onResizeUp, true);
    window.removeEventListener('pointercancel', onResizeCancel, true);
  }
  var resizeQueued = false;
  function onResizeMove(event) {
    if (!resizing || !view) return;
    var r = resizing, scale = view.scale;
    if (r.side !== 'y') {
      var width = clamp(Math.round(r.start.width + (event.clientX - r.x) / scale), ${String(CANVAS_LIMITS.sizePxMin)}, ${String(CANVAS_LIMITS.sizePxMax)});
      [r].concat(r.others).forEach(function (entry) { entry.frame.style.setProperty('width', width + 'px', 'important'); entry.frame.setAttribute('data-fixed-width', ''); });
    }
    if (r.side !== 'x') {
      var height = clamp(Math.round(r.start.height + (event.clientY - r.y) / scale), ${String(CANVAS_LIMITS.sizePxMin)}, ${String(CANVAS_LIMITS.sizePxMax)});
      [r].concat(r.others).forEach(function (entry) { entry.frame.style.setProperty('height', height + 'px', 'important'); entry.frame.setAttribute('data-fixed-height', ''); });
    }
    if (!resizeQueued) { resizeQueued = true; requestAnimationFrame(function () { resizeQueued = false; tellResize('live'); }); }
  }
  function onResizeUp() { endResize('end'); }
  function onResizeCancel() { endResize('cancel'); }
  window.addEventListener('pointermove', function (event) {
    if (resizing || event.buttons !== 0) return;
    var edge = edgeAt(event.clientX, event.clientY);
    if (edge) root.setAttribute('data-stacki-resize', edge.side); else if (root.hasAttribute('data-stacki-resize')) root.removeAttribute('data-stacki-resize');
  }, true);
  window.addEventListener('keydown', function (event) { if (event.key === 'Escape' && resizing) { event.preventDefault(); endResize('cancel'); } }, true);
  window.addEventListener('pointerdown', function (event) {
    var edge = event.button === 0 ? edgeAt(event.clientX, event.clientY) : null;
    if (edge && view) {
      event.preventDefault();
      var frame = edge.frame;
      resizing = { frame: frame, key: boxKey(frame), kind: boxKind(frame), side: edge.side, x: event.clientX, y: event.clientY, start: sizeOf(frame), style: frame.getAttribute('style') || '',
        fixed: { width: frame.hasAttribute('data-fixed-width'), height: frame.hasAttribute('data-fixed-height') },
        hugged: { width: !frame.hasAttribute('data-fixed-width'), height: !frame.hasAttribute('data-fixed-height') }, others: followers(frame, edge.side) };
      root.setAttribute('data-stacki-resize', edge.side);
      try { frame.setPointerCapture(event.pointerId); } catch (e) {}
      window.addEventListener('pointermove', onResizeMove, true);
      window.addEventListener('pointerup', onResizeUp, true);
      window.addEventListener('pointercancel', onResizeCancel, true);
      return;
    }
    var background = !boxOf(event.target);
    if (!view || !(event.button === 1 || (event.button === 0 && (space || background)))) return;
    event.preventDefault();
    var startX = event.clientX, startY = event.clientY, from = view;
    root.setAttribute('data-stacki-panning', '');
    var move = function (next) { moved = true; set({ scale: from.scale, x: from.x + next.clientX - startX, y: from.y + next.clientY - startY }); };
    var end = function () { root.removeAttribute('data-stacki-panning'); window.removeEventListener('pointermove', move, true); window.removeEventListener('pointerup', end, true); window.removeEventListener('pointercancel', end, true); };
    window.addEventListener('pointermove', move, true);
    window.addEventListener('pointerup', end, true);
    window.addEventListener('pointercancel', end, true);
  }, true);
  window.addEventListener('message', function (event) {
    var data = event.data;
    if (event.source !== window.parent || !data || data.type !== TYPE || data.canvas !== ID) return;
    if (data.command === 'inset' && isFinite(data.right) && data.right >= 0) {
      insetRight = data.right;
      if (!moved) fit();
    }
    if (data.command === 'reach') reach = { kind: data.kind === 'group' ? 'group' : 'frame', width: reachOf(data.width), height: reachOf(data.height) };
    if (data.command === 'select') {
      selected = typeof data.frame === 'string' ? data.frame : null;
      target = data.target === 'component' || data.target === 'box' || data.target === 'group' ? data.target : 'none';
      selectedGroup = target === 'group' && typeof data.group === 'string' && /^[^"\\\]]*$/.test(data.group) ? data.group : null;
      tag = null;
      mark();
    }
    // A color being dragged in a picker, painted at once on the frames it will change (or the canvas root), before it
    // is saved: the page's own rewrite brings the saved value. Without a value, what was painted is taken back.
    if (data.command === 'paint' && Array.isArray(data.frames)) {
      var color = typeof data.value === 'string' && data.value.length <= 512 && !/[;{}<>]/.test(data.value) ? data.value : undefined;
      var painted = data.root === true ? [root] : [].filter.call(frames(), function (frame) { return data.frames.indexOf(frame.getAttribute('data-frame')) >= 0; });
      for (var p = 0; p < painted.length; p++) {
        var element = painted[p];
        if (!element.hasAttribute('data-stacki-paint')) element.setAttribute('data-stacki-paint', element.style.getPropertyValue('background'));
        if (color === undefined) {
          var before = element.getAttribute('data-stacki-paint');
          if (data.restore === true) {
            if (before) element.style.setProperty('background', before, 'important'); else element.style.removeProperty('background');
          }
          element.removeAttribute('data-stacki-paint');
        } else {
          element.style.setProperty('background', color, 'important');
        }
      }
    }
    // A Layout choice, drawn at once: each level's arrangement on the element that holds its children, written as the
    // page writes it (canvasPage.ts: no attribute for a level's default). The page's rewrite then brings the same.
    // A changed layout changes the canvas's whole shape, so the view fits it again, as it does when it first opens.
    if (data.command === 'arrange' && data.levels && typeof data.levels === 'object') {
      var names = Object.keys(data.levels).slice(0, ${String(CANVAS_LIMITS.entriesMax)});
      for (var n = 0; n < names.length; n++) arrange(names[n], data.levels[names[n]]);
      moved = false;
      requestAnimationFrame(function () { fit(); });
    }
    if (data.command === 'cancelResize') endResize('cancel');
    if (data.command === 'targets' && Array.isArray(data.frames)) {
      var all = frames();
      for (var t = 0; t < all.length; t++) flag(all[t], 'data-target', data.frames.indexOf(all[t].getAttribute('data-frame')) >= 0);
    }
    if (data.command === 'tag' && isFinite(data.width) && isFinite(data.height) && data.width > 0 && data.height > 0) {
      tag = { width: data.width, height: data.height, inside: data.inside === true };
      hideUnderTag();
    }
    if (data.command === 'zoom' && view) {
      if (data.action === 'fit') { moved = false; fit(); }
      else zoomAt(data.action === 'reset' ? (isFinite(data.unit) && data.unit > 0 ? data.unit : 1) : data.action === 'in' ? view.scale * 1.25 : view.scale / 1.25, window.innerWidth / 2, window.innerHeight / 2);
    }
  });
  if (typeof ResizeObserver === 'function') {
    var refit = new ResizeObserver(function () { queue(); tellSizes(); if (!moved) fit(); if (view) relabel(); });
    refit.observe(world);
    refit.observe(root);
  }
  eager();
  fallbacks();
  pageWidths();
  pageBackground();
  labelColor();
  if (view) { moved = restoredMoved; apply(); if (moved) remember(); else fit(); } else { fit(); }
  if (!view) set({ scale: 1, x: 0, y: 0 });
  post({ event: 'ready' });
})();`;
  assert(!script.includes('</script'), 'The chrome script never closes its element');
  return script;
}

/** A side's size a resize reports: pixels, or back to hugging. */
export type ResizeLength = number | 'hug';

interface CanvasMessage {
  readonly event: 'view' | 'ready' | 'sizes' | 'resize';
  /** A resize on the canvas (`resize`): the frame, how far along, and the sides it changes. */
  readonly resize?: {
    /** The box's key: a frame's, or a group's where `kind` says so. */
    readonly frame: string;
    readonly kind: 'frame' | 'group';
    readonly phase: 'live' | 'end' | 'cancel';
    readonly width: ResizeLength | undefined;
    readonly height: ResizeLength | undefined;
  };
  readonly scale: number | undefined;
  /** Each frame's drawn width and height in the canvas's own pixels, by key (`sizes`). */
  readonly sizes: ReadonlyMap<string, { readonly width: number; readonly height: number }>;
  /** Each group's, by its key, in a `sizes` message: a group's key can be a frame's too (a box around one frame). */
  readonly groupSizes?: ReadonlyMap<string, { readonly width: number; readonly height: number }>;
}

// What the page posts is untrusted until read here: the site's own scripts share its window.
export function canvasMessage(input: unknown, id: string): CanvasMessage | undefined {
  if (typeof input !== 'object' || input === null) {
    return undefined;
  }
  const read = (key: string): unknown => Reflect.get(input, key);
  if (read('type') !== CANVAS_MESSAGE || read('canvas') !== id) {
    return undefined;
  }
  const event = read('event');
  if (event === 'resize') {
    return resizeMessage(read);
  }
  if (event !== 'view' && event !== 'ready' && event !== 'sizes') {
    return undefined;
  }
  const scaleValue = read('scale');
  const scale = typeof scaleValue === 'number' && Number.isFinite(scaleValue) && scaleValue > 0 ? scaleValue : undefined;
  assert(id.length > 0, 'A canvas message is read for one canvas');
  if (event === 'sizes') {
    return { event, scale, sizes: frameSizesOf(read('frames')), groupSizes: frameSizesOf(read('groups')) };
  }
  return { event, scale, sizes: new Map() };
}

const RESIZE_PHASES = ['live', 'end', 'cancel'] as const;

// A `resize` message: a frame key, a phase, and for each side it changes whole bounded pixels or `hug`.
function resizeMessage(read: (key: string) => unknown): CanvasMessage | undefined {
  const frame = read('frame');
  const phase = RESIZE_PHASES.find((candidate) => candidate === read('phase'));
  if (typeof frame !== 'string' || frame.length > CANVAS_LIMITS.keyCharsMax || phase === undefined) {
    return undefined;
  }
  const length = (value: unknown): ResizeLength | undefined =>
    value === 'hug'
      ? 'hug'
      : typeof value === 'number' && Number.isSafeInteger(value) && value >= CANVAS_LIMITS.sizePxMin && value <= CANVAS_LIMITS.sizePxMax
        ? value
        : undefined;
  const kind = read('kind') === 'group' ? ('group' as const) : ('frame' as const);
  const resize = { frame, kind, phase, width: length(read('width')), height: length(read('height')) };
  assert(resize.phase === phase, 'A resize keeps its phase');
  return { event: 'resize', scale: undefined, sizes: new Map(), resize };
}

// The frames' sizes a `sizes` message holds: string keys to two whole, bounded pixel lengths; anything else is left out.
function frameSizesOf(input: unknown): ReadonlyMap<string, { readonly width: number; readonly height: number }> {
  const sizes = new Map<string, { readonly width: number; readonly height: number }>();
  if (typeof input !== 'object' || input === null) {
    return sizes;
  }
  const length = (value: unknown): number | undefined =>
    typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && value <= CANVAS_LIMITS.sizePxMax ? value : undefined;
  for (const [key, value] of Object.entries(input).slice(0, CANVAS_LIMITS.framesMax)) {
    const width = Array.isArray(value) ? length(value[0]) : undefined;
    const height = Array.isArray(value) ? length(value[1]) : undefined;
    if (key.length <= CANVAS_LIMITS.keyCharsMax && width !== undefined && height !== undefined) {
      sizes.set(key, { width, height });
    }
  }
  assert(sizes.size <= CANVAS_LIMITS.framesMax, 'A canvas reports a bounded number of frames');
  return sizes;
}
