// Goal: a tooltip's anchor (the box of the control it names) can never again be passed as the tip's `style`. Its fields were
// `left`, `width`, `top` and `bottom`, all CSS properties, so `style={tooltip.value}` compiled in six places and drew a tip
// as narrow as the button and as tall as the window.
// Method: tsc checks this file in the root project. The function below is never called; its `@ts-expect-error` line must fail
// to compile, so if the anchor became a valid style again tsc reports the directive as unused and the gate fails. The type is
// imported alone (Node cannot load the module's extensionless imports); the runtime test keeps the file in the suite.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { CSSProperties } from 'react';
import type { TooltipAnchor } from '../../../src/ui/delayedTooltip.ts';

export function anchorTypeChecks(anchor: TooltipAnchor): CSSProperties {
  // @ts-expect-error An anchor is not a style: FittedTooltip places the tip from it.
  const style: CSSProperties = anchor;
  return style;
}

test('the anchor names its fields after the control', () => {
  const anchor: TooltipAnchor = { controlLeft: 1, controlWidth: 2, controlTop: 3, controlBottom: 4 };
  assert.deepEqual(
    Object.keys(anchor).filter((field) => !field.startsWith('control')),
    [],
  );
});
