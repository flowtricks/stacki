// Desktop's prop hover preview: hovering an option of a component prop's
// dropdown shows the canvas rendered with that option, and nothing is written —
// no source edit, no undo entry (shared/page/variantOverride.ts). Moving away
// or Escape puts the real rendering back; a click commits through the field's
// ordinary onChange, the one write the pick makes, and its rendering replaces
// the preview. Studio provides the same interface from its own server
// (studio/src/features/settings/VariantPreview.tsx).
//
// Opening the dropdown (not approaching it) asks the canvas to render every option ahead, so a hover or
// a click paints at once. A hover is sent the moment it happens, with no debounce:
// the canvas already keeps one render on its way and only the latest option behind it.

import { useEffect, useMemo } from 'react';
import { assert } from '../../../shared/core/assert';
import { VARIANT_LIMITS, VARIANT_MESSAGE_TYPES, parseVariantOverride, type VariantOverride } from '../../../shared/page/variantOverride';
import type { PropPreview } from '../../features/props/propPreviewContext';
import { tellCanvas } from '../../editor/canvasQuery';

/** How long after the last live value (a nudge) its preview gives way to the written rendering. */
export const DESKTOP_PROP_LIVE_SETTLE_MS = 1_200;

/** Which instance a preview renders: the component's project-relative file and the instance's marker path. */
export interface PropPreviewInstance {
  readonly component: string;
  readonly target: string;
}

/** The instance a selection previews, or undefined when it cannot: no component file in the project, or no marker path. */
export function propPreviewInstance(
  componentPath: string | undefined,
  projectPath: string | undefined,
  target: string | undefined,
): PropPreviewInstance | undefined {
  if (componentPath === undefined || projectPath === undefined || target === undefined) {
    return undefined;
  }
  const root = projectPath.replaceAll('\\', '/').replace(/\/$/, '');
  const file = componentPath.replaceAll('\\', '/');
  if (!file.startsWith(`${root}/`)) {
    return undefined; // An installed package's component: the canvas does not mark it.
  }
  const component = file.slice(root.length + 1);
  if (!component.startsWith('src/')) {
    return undefined;
  }
  if (component.length > VARIANT_LIMITS.pathCharsMax) {
    return undefined;
  }
  return target.length <= VARIANT_LIMITS.pathCharsMax ? { component, target } : undefined;
}

/** The preview for one instance, sending its messages through `send` and waiting through `schedule`. */
export function createDesktopPropPreview(
  instance: PropPreviewInstance,
  io: {
    readonly send: (message: unknown) => void;
    readonly schedule: (delayMs: number, run: () => void) => () => void;
  },
): PropPreview & { readonly dispose: () => void } {
  let prop: string | undefined;
  // The open dropdown's options, as the canvas was asked to render them ahead.
  let options: readonly VariantOverride[] = [];
  // Whether the canvas holds renders made ahead: a cancel has them to drop.
  let ahead = false;
  // Whether the list is open: only then does a hover ask for the renders ahead again.
  let opened = false;
  // The override the canvas was last told to show, so a pick of the option already on
  // show does not ask for it a second time.
  let lastShown: string | undefined;
  let settling: (() => void) | undefined;
  // Whether the canvas may be showing a preview, so a cancel is sent only when one can be undone.
  let shown = false;
  const renderAhead = () => {
    if (!ahead && options.length > 0) {
      ahead = true;
      io.send({ type: VARIANT_MESSAGE_TYPES.prefetch, overrides: options });
    }
  };
  const stopSettling = () => {
    settling?.();
    settling = undefined;
  };
  const cancel = () => {
    stopSettling();
    lastShown = undefined;
    if (shown || ahead) {
      shown = false;
      ahead = false;
      io.send({ type: VARIANT_MESSAGE_TYPES.cancel });
    }
  };
  const showOverride = (override: VariantOverride): void => {
    const key = JSON.stringify(override);
    if (key === lastShown && shown) {
      return;
    }
    lastShown = key;
    shown = true;
    io.send({ type: VARIANT_MESSAGE_TYPES.show, override });
  };
  return {
    prepare: (name, values) => {
      prop = name;
      options = values.map((value) => parseVariantOverride({ ...instance, prop: name, value })).filter((entry) => entry !== undefined);
    },
    // Not at prepare: that is the pointer reaching the trigger, and a pass over a dropdown must not cost the dev server a render per option.
    open: () => {
      opened = true;
      renderAhead();
    },
    hover: (value) => {
      if (prop === undefined) {
        return;
      }
      const override: VariantOverride | undefined = parseVariantOverride({ ...instance, prop, value });
      if (override === undefined) {
        return; // A prop or value the preview cannot carry: the dropdown still picks it.
      }
      assert(override.target === instance.target, 'desktop prop preview: renders the selected instance');
      showOverride(override);
      // The pointer left the list and came back: the canvas dropped the renders it had.
      if (opened) {
        renderAhead();
      }
    },
    cancel,
    // A write takes a save and an Astro render before the canvas shows it, and a run of
    // arrow keys queues behind itself: a heading's maxWidth nudged down from 17 to 6
    // reached the canvas two seconds after the first press. The canvas renders the
    // value through the hover preview's override at once instead (tens of ms), and any
    // pull the page makes meanwhile keeps it (morphVariant.ts). Once the edits pause,
    // the preview is cancelled: the canvas pulls the written page, which by then says
    // the same thing, and an undo in between is never hidden behind a stale override.
    live: (name, value) => {
      stopSettling();
      const override: VariantOverride | undefined = parseVariantOverride({ ...instance, prop: name, value });
      if (override === undefined) {
        return; // A prop the preview cannot carry: its write still shows it.
      }
      assert(override.prop === name, 'desktop prop preview: a live value previews its own prop');
      showOverride(override);
      settling = io.schedule(DESKTOP_PROP_LIVE_SETTLE_MS, () => {
        settling = undefined;
        cancel();
      });
    },
    // A pick: the canvas is told to hold the option it chose for the write that
    // follows (morphVariant.ts).
    commit: () => {
      stopSettling();
      lastShown = undefined;
      ahead = false;
      opened = false;
      options = [];
      if (shown) {
        shown = false;
        io.send({ type: VARIANT_MESSAGE_TYPES.commit });
      }
    },
    dispose: () => {
      opened = false;
      cancel();
    },
  };
}

const windowSchedule = (delayMs: number, run: () => void): (() => void) => {
  const timer = window.setTimeout(run, delayMs);
  return () => window.clearTimeout(timer);
};

/** The selection's preview, cancelled whenever the selection changes or the panel goes. */
export function useDesktopPropPreview(instance: PropPreviewInstance | undefined): PropPreview | undefined {
  const component = instance?.component;
  const target = instance?.target;
  const preview = useMemo(
    () =>
      component === undefined || target === undefined
        ? undefined
        : createDesktopPropPreview(
            { component, target },
            {
              send: (message) => {
                tellCanvas(message);
              },
              schedule: windowSchedule,
            },
          ),
    [component, target],
  );
  useEffect(() => () => preview?.dispose(), [preview]);
  return preview;
}
