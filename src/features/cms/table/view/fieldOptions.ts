// The table's fields as dropdown options, each with its type's icon, for the Sort, Filter and Group panels.
import type { DropdownOption } from '../../../../ui/Dropdown';
import type { TableColumn } from '../tableTypes';

export function fieldOptions(columns: readonly TableColumn[]): readonly DropdownOption<string>[] {
  return columns.map((column) => ({ value: column.key, label: column.label, icon: column.icon }));
}
