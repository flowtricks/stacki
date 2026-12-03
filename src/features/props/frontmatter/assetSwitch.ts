// Where an asset row asks for its replacement. A click on the row, and Switch asset… on an image, open the Assets panel
// itself, the one place a picture is chosen everywhere else in the app (Desktop's left panel, Studio's sidebar), so the
// person sees the whole library at its size. Switch asset… on a video, a sound or a document keeps the pop-up over the
// page, which lists them as files. Either way the pick goes through the same `onPick`.
import { assert } from '../../../../shared/core/assert';
import type { AssetRequest } from '../../../ui/assetPick';

/** What asked: the row's own click, or the menu's Switch asset…. */
export type AssetSwitchOrigin = 'row' | 'menu';

export function assetSwitchPresentation(mediaKind: AssetRequest['mediaKind'], origin: AssetSwitchOrigin): NonNullable<AssetRequest['presentation']> {
  switch (origin) {
    case 'row':
      return 'panel';
    case 'menu':
      return mediaKind === 'image' ? 'panel' : 'overlay';
    default: {
      const exhaustive: never = origin;
      return exhaustive;
    }
  }
}

/** The request a switch sends: `current` is where the panel opens (the asset's folder), `onPick` writes the new path. */
export function assetSwitchRequest(what: {
  readonly mediaKind: AssetRequest['mediaKind'];
  readonly current: string;
  readonly origin: AssetSwitchOrigin;
  /** The binding being replaced, named in the Assets panel's banner and marked on its row. */
  readonly replacing: string;
  readonly onPick: (picked: string) => void;
}): AssetRequest {
  assert(what.current.length > 0, 'A switched asset names its file');
  const presentation = assetSwitchPresentation(what.mediaKind, what.origin);
  assert(presentation === 'panel' || what.origin === 'menu', 'A row click always opens the Assets panel');
  return { mediaKind: what.mediaKind, current: what.current, presentation, replacing: what.replacing, onPick: (picked) => what.onPick(picked) };
}
