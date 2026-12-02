// The one rule for drawing a brand mark on its tile (owner, 2026-12-02): every mark sits on the same dark tile, never a
// white or light one, and is drawn in its brand colour when that colour reads on the tile at 3:1 or better; a darker
// brand colour is lightened just enough to read, and a black or grey one (Vercel, Bun) is drawn in a light neutral.
// Pure; the Packages screen's logos use it, and any other screen's brand marks should too (one rule, one place).
import { assert } from '../../shared/core/assert';

/** The tile every mark sits on: the app's raised dark surface. packages.css draws the same colour. */
export const LOGO_TILE_HEX = '1F1F23';
/** What a mark too dark for the tile is drawn in: the light neutral of the app's text. */
export const LOGO_LIGHT_NEUTRAL_HEX = 'E4E4E7';
/** WCAG's minimum for a graphic that must be seen. */
export const LOGO_CONTRAST_MIN = 3;

const HEX = /^[0-9A-Fa-f]{6}$/;

/** WCAG relative luminance of a six-digit hex colour. */
export function luminanceOf(hex: string): number {
  assert(HEX.test(hex), 'luminanceOf: six hex digits');
  const [red, green, blue] = [0, 2, 4]
    .map((at) => parseInt(hex.slice(at, at + 2), 16) / 255)
    .map((channel) => (channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4));
  const value = 0.2126 * (red ?? 0) + 0.7152 * (green ?? 0) + 0.0722 * (blue ?? 0);
  assert(value >= 0, 'luminanceOf: never negative');
  return value;
}

export function contrastOf(one: string, two: string): number {
  const [first, second] = [luminanceOf(one), luminanceOf(two)];
  return (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05);
}

/** Steps of lightening toward white a brand colour may take before it gives way to the light neutral. */
const LIGHTEN_STEPS = 10;

function mixedWithWhite(hex: string, share: number): string {
  return [0, 2, 4]
    .map((at) => parseInt(hex.slice(at, at + 2), 16))
    .map((channel) => Math.round(channel + (255 - channel) * share))
    .map((channel) => channel.toString(16).padStart(2, '0'))
    .join('')
    .toUpperCase();
}

/** True for a black or grey brand colour: lightening it only makes grey, so the light neutral is drawn instead. */
function colourless(hex: string): boolean {
  const channels = [0, 2, 4].map((at) => parseInt(hex.slice(at, at + 2), 16));
  return Math.max(...channels) - Math.min(...channels) < 24;
}

/**
 * The colour a mark is drawn in on the tile: its brand colour when it reads; else that colour lightened toward white
 * just enough to read (ESLint's purple stays purple); a black or grey mark (Vercel, Bun) in the light neutral.
 */
export function logoFillOf(brandHex: string): string {
  assert(HEX.test(brandHex), 'logoFillOf: six hex digits');
  let fill = LOGO_LIGHT_NEUTRAL_HEX;
  if (contrastOf(brandHex, LOGO_TILE_HEX) >= LOGO_CONTRAST_MIN) {
    fill = brandHex.toUpperCase();
  } else if (!colourless(brandHex)) {
    for (let step = 1; step <= LIGHTEN_STEPS; step += 1) {
      const lighter = mixedWithWhite(brandHex, step / LIGHTEN_STEPS);
      if (contrastOf(lighter, LOGO_TILE_HEX) >= LOGO_CONTRAST_MIN) {
        fill = lighter;
        break;
      }
    }
  }
  assert(contrastOf(fill, LOGO_TILE_HEX) >= LOGO_CONTRAST_MIN, 'logoFillOf: what is drawn reads on the tile');
  return fill;
}
