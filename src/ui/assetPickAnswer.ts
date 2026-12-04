// The order an asset pick is answered in: the field that asked, and the end of the pick (assetPick.ts).
import { flushSync } from 'react-dom';
import { assert } from '../../shared/core/assert';
import type { AssetRequest } from './assetPick';

/** The pop-up's surface (AssetPickOverlay.tsx); while it is drawn, its modal dialog is open. */
const OVERLAY_SELECTOR = '.asset-pick-overlay';

/**
 * Answers a pick in the order its presentation needs. A pop-up is a modal dialog, and while it is open everything
 * outside it is inert: a rich text field cannot take focus back, so the browser's editing command that places an
 * image lands nowhere, and the image was dropped with nothing written. So a pop-up is closed first, at once, and the
 * field is answered after. A pick from the side panel answers the field first, as it always has: ending that pick
 * moves the panel on to the element that was just given its asset.
 */
export function answerAssetPick(request: Pick<AssetRequest, 'presentation'>, end: () => void, write: () => void): void {
  if (request.presentation === 'overlay') {
    flushSync(end);
    assert(document.querySelector(OVERLAY_SELECTOR) === null, 'The pick pop-up is closed before its field is answered');
    write();
  } else {
    write();
    end();
  }
}
