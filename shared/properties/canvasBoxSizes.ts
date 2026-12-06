// A group box's own size on the component canvas. A box that holds other boxes (a group: "variant: columns" around its
// "reverse" frames) hugs what it holds or has a fixed size; a frame (a box that holds the component) fills its group or
// has a fixed size, and keeps that in `frames` as before (componentCanvas.ts). Group sizes are stored apart, by the
// group's depth and then by scope key (ComponentCanvas.boxes), so "All frames" at a depth (one key that reaches every
// group there: canvasGroups.ts levelScope) never reaches a group at another depth, and a group's own key (This frame)
// wins over it, as a frame's own value wins over All frames.
//
// Pure: values in, values out. The panel reads (resolveBox, boxOverrides, boxSource), the hook writes (withBoxSize,
// withoutBoxOverrides), the canvas page draws what resolveBox says.
import { assert } from '../core/assert';
import {
  frameLength,
  keyPairs,
  scopeHolds,
  withComponentSettings,
  type BoxSize,
  type ComponentCanvas,
  type ComponentCanvasFile,
  type FrameLength,
} from './componentCanvas';

export type BoxSide = 'width' | 'height';

/** A group's size as drawn: each side hug (the default) or pixels. */
export interface ResolvedBox {
  readonly width: FrameLength;
  readonly height: FrameLength;
}

/** The size a group at `depth` with key `key` shows: every entry at its depth whose scope holds it, the narrowest last. */
export function resolveBox(settings: ComponentCanvas | undefined, depth: number, key: string): ResolvedBox {
  const held = holding(settings, depth, key);
  const side = (name: BoxSide): FrameLength => held.reduce<FrameLength>((shown, [, size]) => size[name] ?? shown, 'hug');
  return { width: side('width'), height: side('height') };
}

/** The scope whose entry gives a group's side its value; undefined where none does (it hugs by default). */
export function boxSource(settings: ComponentCanvas | undefined, depth: number, key: string, side: BoxSide): string | undefined {
  const giving = holding(settings, depth, key).filter(([, size]) => size[side] !== undefined);
  return giving.at(-1)?.[0];
}

/**
 * The groups among `groups` (keys of groups at `depth` the scope reaches) whose own or a narrower entry than `scope` sets
 * `side`: they show their own value whatever is set at the scope, and the panel says so in orange.
 */
export function boxOverrides(settings: ComponentCanvas | undefined, depth: number, groups: readonly string[], scope: string, side: BoxSide): readonly string[] {
  return groups.filter((group) => {
    assert(scopeHolds(scope, group), 'A group overridden is one the scope reaches');
    const source = boxSource(settings, depth, group, side);
    return source !== undefined && source !== scope && keyPairs(source).length > keyPairs(scope).length;
  });
}

/** The file with one side of the groups at `depth` that `scope` reaches set, or cleared with `undefined`. */
export function withBoxSize(
  file: ComponentCanvasFile,
  component: string,
  target: { readonly depth: number; readonly scope: string; readonly side: BoxSide },
  value: FrameLength | undefined,
): ComponentCanvasFile {
  const length = value === undefined ? undefined : frameLength(value);
  const next = withEntry(file, component, target, (size) => ({ ...size, [target.side]: length }));
  const written = next.components[component]?.boxes?.[String(target.depth)]?.[target.scope]?.[target.side];
  assert(written === length, 'A group size is written as given');
  return next;
}

/** The file with `side` cleared from every entry narrower than `scope` that reaches one of `groups`: they take its value. */
export function withoutBoxOverrides(
  file: ComponentCanvasFile,
  component: string,
  target: { readonly depth: number; readonly scope: string; readonly side: BoxSide },
  groups: readonly string[],
): ComponentCanvasFile {
  const entries = Object.keys(file.components[component]?.boxes?.[String(target.depth)] ?? {});
  const narrower = entries.filter((scope) => scope !== target.scope && scopeHolds(target.scope, scope) && groups.some((group) => scopeHolds(scope, group)));
  const next = narrower.reduce(
    (current, scope) => withEntry(current, component, { ...target, scope }, (size) => ({ ...size, [target.side]: undefined })),
    file,
  );
  assert(boxOverrides(next.components[component], target.depth, groups, target.scope, target.side).length === 0, 'Reset leaves no group its own value');
  return next;
}

// The entries at a depth that hold `key`, widest first, so a narrower one is read after (and wins over) a wider one.
function holding(settings: ComponentCanvas | undefined, depth: number, key: string): readonly (readonly [string, BoxSize])[] {
  assert(Number.isSafeInteger(depth), 'A box depth is a whole number');
  assert(depth > 0, 'A box depth starts at 1');
  const entries = Object.entries(settings?.boxes?.[String(depth)] ?? {}).filter(([scope]) => scopeHolds(scope, key));
  return [...entries].sort(([left], [right]) => keyPairs(left).length - keyPairs(right).length);
}

// One entry rewritten; an entry left with no side leaves, a depth left with no entry leaves, as empty frames do.
function withEntry(
  file: ComponentCanvasFile,
  component: string,
  target: { readonly depth: number; readonly scope: string },
  change: (size: BoxSize) => { readonly width?: FrameLength | undefined; readonly height?: FrameLength | undefined },
): ComponentCanvasFile {
  const settings = file.components[component] ?? {};
  const depth = String(target.depth);
  const scopes: Record<string, BoxSize> = { ...settings.boxes?.[depth] };
  const changed = change(scopes[target.scope] ?? {});
  const size: BoxSize = {
    ...(changed.width === undefined ? {} : { width: changed.width }),
    ...(changed.height === undefined ? {} : { height: changed.height }),
  };
  if (size.width === undefined && size.height === undefined) {
    delete scopes[target.scope];
  } else {
    scopes[target.scope] = size;
  }
  const boxes: Record<string, Readonly<Record<string, BoxSize>>> = { ...settings.boxes };
  if (Object.keys(scopes).length === 0) {
    delete boxes[depth];
  } else {
    boxes[depth] = scopes;
  }
  return withComponentSettings(file, component, { ...settings, boxes: Object.keys(boxes).length === 0 ? undefined : boxes });
}
