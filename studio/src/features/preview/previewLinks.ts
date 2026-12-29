import { installPreviewLinks } from '../../../vendor/stacki/electron/preload/frameInteraction';

// Imported first by the frame client, so the preview hears a click as it starts, before a
// window listener of any other module can stop it. It only watches there: the page's own
// handlers run first, and the preview places a link once none of them cancelled the click.
// A frame on its own (no parent) is a visitor's tab, where the browser needs no help.
if (window.parent !== window) {
  installPreviewLinks();
}
