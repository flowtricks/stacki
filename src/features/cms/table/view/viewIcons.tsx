// The view bar's icons, each from the central icon set (src/ui/central), as Airtable's toolbar reads: columns for
// the fields menu, an eye for shown fields, stacked rows for grouping, a vertical expand for row height, arrows for a
// sort's direction. Icons the app already names (Icons.tsx) are reused where they say the same thing.
import { centralIcon } from '../../../../ui/central/CentralIcon';
import {
  arrowDown as centralArrowDown,
  arrowUp as centralArrowUp,
  columns as centralColumns,
  eye as centralEye,
  sectionRows as centralSectionRows,
  textBlock as centralTextBlock,
} from '../../../../ui/central/centralGeometry';

export const FieldsIcon = /* @__PURE__ */ centralIcon(centralColumns);
export const ShownIcon = /* @__PURE__ */ centralIcon(centralEye);
export const GroupIcon = /* @__PURE__ */ centralIcon(centralSectionRows);
export const LongTextIcon = /* @__PURE__ */ centralIcon(centralTextBlock);
export const ArrowUpIcon = /* @__PURE__ */ centralIcon(centralArrowUp);
export const ArrowDownSmallIcon = /* @__PURE__ */ centralIcon(centralArrowDown);
