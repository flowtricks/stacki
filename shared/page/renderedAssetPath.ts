// A project media file's address as the development server renders it, read back as the file writes it. Shared by the
// rich text editors and the canvas's preload.

import { assert } from '../core/assert';

/** The image files a page may import from src/. */
export const IMAGE_FILE = /\.(png|jpe?g|webp|avif|gif|svg|tiff?)$/i;
/** The video files a page may import from src/. */
export const VIDEO_FILE = /\.(mp4|webm|mov|m4v|ogv)$/i;

/** The address the preview renders for a project file, without the development server's own query and prefix. */
export function renderedAssetPath(address: string): string {
  const path = address.split(/[?#]/)[0] ?? '';
  if (!IMAGE_FILE.test(path) && !VIDEO_FILE.test(path)) {
    return address;
  }
  if (path.startsWith('/src/')) {
    return path;
  }
  const at = path.startsWith('/@fs/') ? path.lastIndexOf('/src/') : -1;
  const written = at < 0 ? address : path.slice(at);
  assert(written === address || written.startsWith('/src/'), 'An address is left as it is or read back as a source file');
  return written;
}
