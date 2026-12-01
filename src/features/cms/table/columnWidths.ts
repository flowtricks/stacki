// Column widths a person dragged, per table, kept in this browser. A width is
// clamped on the way in and on the way out, so a stored value from an older
// build or another device can never draw a column too narrow to grab again.
import { useCallback, useEffect, useRef, useState } from 'react';
import { assert } from '../../../../shared/core/assert';
import { TABLE_LIMITS } from './tableLimits';

type Widths = Readonly<Record<string, number>>;

export function clampWidth(widthPx: number): number {
  const width = Math.round(Math.min(Math.max(widthPx, TABLE_LIMITS.widthPxMin), TABLE_LIMITS.widthPxMax));
  assert(width >= TABLE_LIMITS.widthPxMin, 'clampWidth: never narrower than the minimum');
  assert(width <= TABLE_LIMITS.widthPxMax, 'clampWidth: never wider than the maximum');
  return width;
}

/** Stored widths as read back: only known shapes, only finite numbers, bounded in count. */
export function parseWidths(raw: string | undefined): Widths {
  if (raw === undefined) {
    return {};
  }
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return {};
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return {};
  }
  const widths: Record<string, number> = {};
  for (const [key, width] of Object.entries(value).slice(0, TABLE_LIMITS.columnsMax + 1)) {
    if (typeof width === 'number' && Number.isFinite(width) && key.length <= 200) {
      widths[key] = clampWidth(width);
    }
  }
  return widths;
}

export function useColumnWidths(storageKey: string): readonly [Widths, (key: string, widthPx: number) => void] {
  const key = `stacki:cms-table-widths:${storageKey}`;
  const [widths, setWidths] = useState<Widths>(() => parseWidths(readStored(key)));
  const stored = useRef(widths);
  // Written after the drag has drawn, once per change, never inside a state update.
  useEffect(() => {
    if (stored.current === widths) {
      return;
    }
    stored.current = widths;
    try {
      localStorage.setItem(key, JSON.stringify(widths));
    } catch {
      // Blocked storage: the width lasts while the table is open.
    }
  }, [key, widths]);
  const resize = useCallback((column: string, widthPx: number) => {
    setWidths((previous) => ({ ...previous, [column]: clampWidth(widthPx) }));
  }, []);
  return [widths, resize];
}

function readStored(key: string): string | undefined {
  try {
    return localStorage.getItem(key) ?? undefined;
  } catch {
    return undefined;
  }
}
