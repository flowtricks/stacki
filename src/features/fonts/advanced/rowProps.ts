// What every advanced row takes: the setting as astro.config has it, whether it may be edited, and `send`,
// which opens Review changes for one edit (advancedModel.ts `advancedAction`).
import type { ReactNode } from 'react';
import type { AdvancedEdit, AdvancedSetting } from '../../../../shared/properties/fonts/fontAdvanced';
import type { RowStatus } from './SettingRow';
import type { FieldSupport } from './supportModel';

export interface RowProps<T> {
  readonly setting: AdvancedSetting<T>;
  readonly editable: boolean;
  readonly version: string | undefined;
  readonly send: (edit: AdvancedEdit) => void;
  /** What ends the field's label line: its changed mark and undo. */
  readonly end?: ReactNode;
  /** What the font supports, for the choices this field offers (supportModel.ts). */
  readonly support: FieldSupport;
}

export function statusOf<T>(setting: AdvancedSetting<T>): RowStatus {
  return setting.kind;
}

/** The value written, or the default the row shows when nothing is (Astro's own default). */
export function valueOr<T>(setting: AdvancedSetting<T>, fallback: T): T {
  return setting.kind === 'value' ? setting.value : fallback;
}
