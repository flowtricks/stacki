// How the canvas groups its frames, so a value is said once over all the frames that show it: frames that share the
// first split prop's value sit in one box headed with it, within it those that share the next, and so on. A value only
// one frame shows gets no box of its own unless a sibling is boxed: then it is boxed too, so titles and frame tops at
// that level line up. A box that would hold nothing but one box takes its header into its own. Each frame is captioned
// with what the boxes around it do not already say. Frames keep the order the split makes them in (each
// prop's values in the order the component lists them). Pure; the canvas page and the Navigator both draw this tree.
import { assert } from '../../../../shared/core/assert';
import {
  CANVAS_LEVEL,
  CANVAS_LIMITS,
  frameKey,
  keyPairs,
  scopeHolds,
  type CanvasFrame,
  type CanvasLevels,
  type FramePart,
} from '../../../../shared/properties/componentCanvas';

export interface CanvasFrameLeaf {
  readonly kind: 'frame';
  readonly key: string;
  /** What its caption says: the split values no box around it says. */
  readonly caption: readonly FramePart[];
}

export interface CanvasGroup {
  readonly kind: 'group';
  /** The split values every frame inside shows, as a frame key: the box's name, and its scope. */
  readonly key: string;
  /** What its header says: one split value, or more where a box held only another, or all a lone frame has left. */
  readonly header: readonly FramePart[];
  readonly children: readonly CanvasTreeItem[];
}

export type CanvasTreeItem = CanvasFrameLeaf | CanvasGroup;

type Grouped = Pick<CanvasFrame, 'key' | 'parts'>;

export function groupFrames(frames: readonly Grouped[]): readonly CanvasTreeItem[] {
  assert(frames.length <= CANVAS_LIMITS.framesMax, 'A canvas groups a bounded number of frames');
  const tree = level(frames, 0);
  assert(leafCount(tree) === frames.length, 'Every frame is in the tree once');
  return tree;
}

/** The levels a canvas can lay out (componentCanvas.ts CanvasLevels): its groups, and whether its top level goes down. */
export function canvasLevels(items: readonly CanvasTreeItem[], frames: readonly { readonly row: number }[]): CanvasLevels {
  const groups: string[] = [];
  const pending = [...items];
  for (let visited = 0; visited < CANVAS_LIMITS.framesMax * (CANVAS_LIMITS.splitPropsMax + 1); visited++) {
    const next = pending.pop();
    if (next === undefined) {
      break;
    }
    if (next.kind === 'group') {
      // A box around one frame has nothing to lay out, so it is no level: no Layout is offered for it.
      if (next.children.length > 1) {
        groups.push(next.key);
      }
      pending.push(...next.children);
    }
  }
  assert(pending.length === 0, 'Every level is counted');
  return { groups, stacked: items.some((entry) => entry.kind === 'group') || frames.some((frame) => frame.row > 0) };
}

/**
 * The levels a Layout chosen for a set of frames arranges: every group of several whose frames are all in the set. The
 * canvas itself is not one: it is arranged only while it is selected (rootLayoutTargets). A set of one frame reaches none.
 */
export function layoutTargets(items: readonly CanvasTreeItem[], reached: ReadonlySet<string>): readonly string[] {
  const targets: string[] = [];
  const pending = [...items];
  for (let visited = 0; visited < CANVAS_LIMITS.framesMax * (CANVAS_LIMITS.splitPropsMax + 1); visited++) {
    const next = pending.shift();
    if (next === undefined) {
      break;
    }
    if (next.kind === 'group') {
      if (next.children.length > 1) {
        if (framesOf(next).every((key) => reached.has(key))) {
          targets.push(next.key);
        }
      }
      pending.unshift(...next.children);
    }
  }
  assert(pending.length === 0, 'Every level is weighed');
  return targets;
}

/**
 * The levels the Layout of the canvas root (its <html>, selected) arranges: the whole canvas, which is its own level and
 * every group of several in it. The root's Layout once arranged its own level alone; on a canvas with groups, whose top
 * level already goes down the page, it then said Stacked while every group's frames sat side by side, and choosing
 * Stacked changed nothing. Now it says what the whole canvas shows (Mixed while levels differ), and a choice lays out
 * every level alike. A selected group, or a frame's scope, still arranges its own groups alone (layoutTargets).
 */
export function rootLayoutTargets(items: readonly CanvasTreeItem[]): readonly string[] {
  const every = new Set(items.flatMap((entry) => (entry.kind === 'frame' ? [entry.key] : framesOf(entry))));
  assert(every.size === leafCount(items), 'The root reaches every frame on the canvas');
  const targets = [CANVAS_LEVEL, ...layoutTargets(items, every)];
  assert(targets[0] === CANVAS_LEVEL, 'The canvas level comes first, where an edit starts');
  return targets;
}

/**
 * A box of the canvas, where the Navigator lists it: its depth under the canvas root (1 for a top-level box, 2 for one
 * inside it, and so on), the frames inside it (a frame's box holds itself), and the level a Layout on it arranges when
 * it holds only one thing (`around`: the nearest group of several around it, or the canvas's own level).
 */
export interface CanvasBoxPlace {
  readonly kind: 'frame' | 'group';
  readonly key: string;
  readonly depth: number;
  readonly frames: readonly string[];
  readonly around: string;
}

/**
 * Every box of the tree with its place, level by level from the top. A box's level is its depth: the boxes "All frames"
 * reaches for a selected box are every box at its depth across the whole canvas, whatever group each sits in (the inner
 * `variant: stack` and the `reverse: true` and `reverse: false` boxes of every variant alike).
 */
export function boxPlaces(items: readonly CanvasTreeItem[]): readonly CanvasBoxPlace[] {
  const total = leafCount(items);
  const places: CanvasBoxPlace[] = [];
  let level: readonly { readonly item: CanvasTreeItem; readonly around: string }[] = items.map((item) => ({ item, around: CANVAS_LEVEL }));
  // Every group holds several things or one frame (groupFrames collapses a box that holds one box), so the tree is no
  // deeper than it has frames, plus the frames' own boxes: the bound comes from the canvas itself.
  for (let depth = 1; depth <= total + 1; depth++) {
    if (level.length === 0) {
      break;
    }
    const next: { readonly item: CanvasTreeItem; readonly around: string }[] = [];
    for (const { item, around } of level) {
      if (item.kind === 'frame') {
        places.push({ kind: 'frame', key: item.key, depth, frames: [item.key], around });
      } else {
        places.push({ kind: 'group', key: item.key, depth, frames: framesOf(item), around });
        const within = item.children.length > 1 ? item.key : around;
        next.push(...item.children.map((child) => ({ item: child, around: within })));
      }
    }
    level = next;
  }
  assert(level.length === 0, 'Every box is placed');
  assert(places.filter((place) => place.kind === 'frame').length === total, 'Every frame has a box');
  return places;
}

/** The place of the box selected on the canvas: a group's box by its key, else the frame's own box. */
export function placeOf(places: readonly CanvasBoxPlace[], box: { readonly kind: 'frame' | 'group'; readonly key: string }): CanvasBoxPlace | undefined {
  return places.find((place) => place.kind === box.kind && place.key === box.key);
}

/** The boxes directly inside a box: those one level deeper whose frames are its own. A frame's box holds none. */
export function heldBoxes(places: readonly CanvasBoxPlace[], place: CanvasBoxPlace): readonly CanvasBoxPlace[] {
  if (place.kind === 'frame') {
    return [];
  }
  const own = new Set(place.frames);
  const held = places.filter((candidate) => candidate.depth === place.depth + 1 && candidate.frames.every((frame) => own.has(frame)));
  assert(held.length > 0, 'A group holds at least one box');
  return held;
}

/** The frames inside every box at `depth`: what "All frames" reaches from a box at that depth. */
export function levelFrames(places: readonly CanvasBoxPlace[], depth: number): readonly string[] {
  const frames = places.filter((place) => place.depth === depth).flatMap((place) => place.frames);
  assert(new Set(frames).size === frames.length, 'Boxes at one depth hold no frame twice');
  return frames;
}

/**
 * The stored scope that reaches exactly `reached` among `frames`: `` (every frame) where the level holds them all, as
 * it does on every canvas whose frames sit at one depth, else the widest group key whose frames they are. Undefined
 * when no one key reaches exactly those frames (two branches deeper than a third): an "All frames" there would reach
 * frames at another depth, so none is offered. Only frame keys are ever stored, so older versions read the file as
 * before; a level's value is that key's entry, and a frame's own value (a narrower entry) wins over it.
 */
export function levelScope(places: readonly CanvasBoxPlace[], frames: readonly string[], reached: readonly string[]): string | undefined {
  const wanted = [...reached].sort().join('\n');
  const candidates = ['', ...places.filter((place) => place.kind === 'group').map((place) => place.key)];
  const fits = candidates.filter(
    (scope) =>
      frames
        .filter((frame) => scopeHolds(scope, frame))
        .sort()
        .join('\n') === wanted,
  );
  fits.sort((left, right) => keyPairs(left).length - keyPairs(right).length);
  return fits[0];
}

/**
 * Where Frame settings' edits start when a box is selected afresh: All frames, the one key that reaches every box at its
 * depth (levelScope), since a box's size, background and layout are the canvas's look at that level and This frame is
 * the override. The box's own key where no one key reaches its level, or where its level is the box alone (All frames
 * is then not offered: CanvasScopeControl.tsx boxScopes).
 */
export function startingBoxScope(
  places: readonly CanvasBoxPlace[],
  frames: readonly string[],
  box: { readonly kind: 'frame' | 'group'; readonly key: string },
): string {
  const place = placeOf(places, box);
  assert(place !== undefined, 'A box selected is a box of the canvas');
  const wide = levelScope(places, frames, levelFrames(places, place.depth));
  if (wide === undefined) {
    return place.key;
  }
  const reached = frames.filter((frame) => scopeHolds(wide, frame)).length;
  return reached > place.frames.length ? wide : place.key;
}

// The keys of the frames inside a group.
function framesOf(group: CanvasGroup): readonly string[] {
  const keys: string[] = [];
  const pending: CanvasTreeItem[] = [group];
  for (let visited = 0; visited < CANVAS_LIMITS.framesMax * (CANVAS_LIMITS.splitPropsMax + 1); visited++) {
    const next = pending.pop();
    if (next === undefined) {
      break;
    }
    if (next.kind === 'frame') {
      keys.push(next.key);
    } else {
      pending.push(...next.children);
    }
  }
  assert(pending.length === 0, 'Every frame of a group is found');
  return keys;
}

// The items of one level: the frames that share the part at `depth`, grouped. The depth is bounded by the split.
function level(frames: readonly Grouped[], depth: number): readonly CanvasTreeItem[] {
  assert(depth <= CANVAS_LIMITS.splitPropsMax, 'Groups nest no deeper than the split');
  const buckets = new Map<string, Grouped[]>();
  for (const frame of frames) {
    const part = frame.parts[depth];
    // A frame with no value left to share stands on its own.
    const shared = part === undefined ? `\u0000${frame.key}` : frameKey([part]);
    const bucket = buckets.get(shared);
    if (bucket === undefined) {
      buckets.set(shared, [frame]);
    } else {
      bucket.push(frame);
    }
  }
  const held = [...buckets.values()];
  const items = held.map((bucket) => item(bucket, depth));
  if (!items.some((entry) => entry.kind === 'group')) {
    return items;
  }
  return items.map((entry, index) => (entry.kind === 'group' ? entry : boxedAlone(entry, held[index]?.[0], depth)));
}

// A lone frame beside boxes, in a box like theirs: headed with all it has left to say. The box reaches that one frame,
// so it is keyed (and scoped) as the frame is. A frame with no value left has no title to give a box.
function boxedAlone(leaf: CanvasFrameLeaf, frame: Grouped | undefined, depth: number): CanvasTreeItem {
  assert(frame !== undefined, 'A lone frame comes from its own bucket');
  assert(frame.key === leaf.key, 'A box is headed from the frame it holds');
  const header = frame.parts.slice(depth);
  return header.length === 0 ? leaf : { kind: 'group', key: leaf.key, header, children: [leaf] };
}

function item(bucket: readonly Grouped[], depth: number): CanvasTreeItem {
  const first = bucket[0];
  assert(first !== undefined, 'A bucket holds a frame');
  if (bucket.length === 1) {
    const rest = first.parts.slice(depth);
    // Every frame is captioned: one whose boxes say all it shows is named by the last of those values.
    return { kind: 'frame', key: first.key, caption: rest.length > 0 ? rest : first.parts.slice(-1) };
  }
  const shared = first.parts.slice(0, depth + 1);
  const part = shared[depth];
  assert(part !== undefined, 'Frames that share a box share its value');
  const children = level(bucket, depth + 1);
  const only = children.length === 1 ? children[0] : undefined;
  if (only?.kind === 'group') {
    return { ...only, header: [part, ...only.header] };
  }
  return { kind: 'group', key: frameKey(shared), header: [part], children };
}

function leafCount(items: readonly CanvasTreeItem[]): number {
  let count = 0;
  const pending = [...items];
  for (let visited = 0; visited < CANVAS_LIMITS.framesMax * (CANVAS_LIMITS.splitPropsMax + 1); visited++) {
    const next = pending.pop();
    if (next === undefined) {
      break;
    }
    if (next.kind === 'frame') {
      count += 1;
    } else {
      pending.push(...next.children);
    }
  }
  return count;
}
