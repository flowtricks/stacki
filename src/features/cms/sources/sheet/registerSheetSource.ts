// The "Google Sheet or CSV link" kind's place in the CMS panel: its Add source step and its read-only table's header
// controls (Refresh, the stale tag, the sheet's menu). Called once from addSource/registeredSteps.ts.
import { registerSourceStep } from '../addSource/sourceSteps';
import { registerSourceTools } from '../SourceStatus';
import { SheetSourceStep } from './SheetSourceStep';
import { SheetSourceTools } from './SheetSourceTools';

export function registerSheetSource(): void {
  registerSourceStep('sheet-link', SheetSourceStep);
  registerSourceTools('sheet-link', SheetSourceTools);
}
