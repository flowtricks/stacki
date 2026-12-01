// The panel's writers, each stating where a value must stand among the tag's
// spreads to take effect (src/editor/spread, `placement`). Every field and the
// Attributes section write through these, so no edit lands where the spread
// would silently beat it.

import type { SpreadReading } from '../../../editor/spread/spreadFields';
import type { PropPlacements } from '../../../editor/editGestures';
import type { PropValues } from '../propRules';
import type { ElementPropsPanelProps } from '../propsPanelTypes';

export function placementsFor(reading: SpreadReading, values: PropValues): PropPlacements | undefined {
  if (!reading.spreads) {
    return undefined;
  }
  const placed = Object.entries(values).flatMap(([name, value]) => {
    const placement = value === undefined ? undefined : reading.field(name).placement;
    return placement === undefined ? [] : [[name, placement] as const];
  });
  return placed.length === 0 ? undefined : Object.fromEntries(placed);
}

type Writers = Pick<ElementPropsPanelProps, 'onSetProp' | 'onSetProps' | 'onSetAssetProp'>;

export function placedWriters(props: Writers, reading: SpreadReading): Writers {
  if (!reading.spreads) {
    return props;
  }
  const { onSetProp, onSetProps, onSetAssetProp } = props;
  return {
    onSetProp: (name, value, immediate) => {
      const placements = placementsFor(reading, { [name]: value });
      if (placements === undefined) {
        onSetProp(name, value, immediate);
      } else {
        onSetProp(name, value, immediate, placements);
      }
    },
    ...(onSetProps === undefined
      ? {}
      : {
          onSetProps: (nodeId, values) => onSetProps(nodeId, values, placementsFor(reading, values)),
        }),
    ...(onSetAssetProp === undefined
      ? {}
      : {
          onSetAssetProp: (nodeId, name, picked, reference, also) =>
            // The picked value is not known yet, so it is placed as any value for this prop is.
            onSetAssetProp(nodeId, name, picked, reference, also, placementsFor(reading, { ...also, [name]: { type: 'string', value: '' } })),
        }),
  };
}
