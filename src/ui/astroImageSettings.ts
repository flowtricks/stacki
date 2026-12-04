// The settings of an MDX `<Image />` the image popover offers, and which the project's installed Astro supports.
// `layout`, `fit`, `position` and `priority` came in astro@5.10.0 (docs.astro.build, astro:assets reference); `loading`
// and `class` are the `<img>` attributes `<Image />` passes on, so every version takes them. A project whose Astro
// version cannot be read is offered the settings every version has.
//
// A setting's value is kept as the tag writes it (`{800}`, `"constrained"`, or nothing for a bare `priority`), so one
// the person did not change is written back as it was.
import { assert } from '../../shared/core/assert';
import type { AstroImageProp } from '../../shared/page/markdownAstro';

export const ASTRO_IMAGE_SETTINGS = ['width', 'height', 'layout', 'fit', 'position', 'loading', 'priority', 'class'] as const;
export type AstroImageSetting = (typeof ASTRO_IMAGE_SETTINGS)[number];

export const ASTRO_LAYOUTS = ['constrained', 'full-width', 'fixed', 'none'] as const;
export const ASTRO_FITS = ['cover', 'contain', 'fill', 'none', 'scale-down'] as const;
export const ASTRO_LOADINGS = ['lazy', 'eager'] as const;

/** The Astro release that brought responsive images: layout, fit, position and priority. */
const RESPONSIVE_SINCE: readonly [number, number] = [5, 10];
const RESPONSIVE_SETTINGS: ReadonlySet<AstroImageSetting> = new Set(['layout', 'fit', 'position', 'priority']);

/** The settings this Astro version supports, in the order the popover shows them. */
export function supportedSettings(version: string | undefined): readonly AstroImageSetting[] {
  const responsive = version !== undefined && atLeast(version, RESPONSIVE_SINCE);
  const settings = ASTRO_IMAGE_SETTINGS.filter((setting) => responsive || !RESPONSIVE_SETTINGS.has(setting));
  assert(settings.includes('width'), 'supportedSettings: every version sizes an image');
  assert(settings.length <= ASTRO_IMAGE_SETTINGS.length, 'supportedSettings: no setting twice');
  return settings;
}

function atLeast(version: string, minimum: readonly [number, number]): boolean {
  const match = /^(\d+)\.(\d+)/.exec(version.trim());
  if (match === null) {
    return false;
  }
  const major = Number.parseInt(match[1] ?? '0', 10);
  const minor = Number.parseInt(match[2] ?? '0', 10);
  if (major === minimum[0]) {
    return minor >= minimum[1];
  }
  return major > minimum[0];
}

/** A setting's value as the popover shows it: a number or word without its quotes or braces, `true` for a bare flag. */
export function settingValue(props: readonly AstroImageProp[], name: AstroImageSetting): string | undefined {
  const prop = props.find((candidate) => candidate.name === name);
  if (prop === undefined) {
    return undefined;
  }
  if (prop.value === '') {
    return 'true';
  }
  return prop.value.replace(/^\{\s*(.*?)\s*\}$/, '$1').replace(/^"(.*)"$|^'(.*)'$/, '$1$2');
}

/** The settings with one set to `value` (as typed), or taken out when it is undefined or empty; the others keep their place. */
export function withSetting(props: readonly AstroImageProp[], name: AstroImageSetting, value: string | undefined): readonly AstroImageProp[] {
  const written = value === undefined || value.trim() === '' ? undefined : writtenValue(name, value.trim());
  const at = props.findIndex((prop) => prop.name === name);
  if (written === undefined) {
    return props.filter((prop) => prop.name !== name);
  }
  const prop = { name, value: written };
  const next = at === -1 ? [...props, prop] : props.map((candidate, index) => (index === at ? prop : candidate));
  assert(next.filter((candidate) => candidate.name === name).length === 1, 'withSetting: the setting is written once');
  return next;
}

function writtenValue(name: AstroImageSetting, value: string): string | undefined {
  switch (name) {
    case 'width':
    case 'height': {
      const number = Number.parseInt(value, 10);
      return Number.isSafeInteger(number) && number > 0 ? `{${String(number)}}` : undefined;
    }
    case 'priority':
      return value === 'true' ? '' : undefined;
    case 'layout':
    case 'fit':
    case 'position':
    case 'loading':
    case 'class':
      return `"${value.replace(/"/g, '')}"`;
    default: {
      const exhaustive: never = name;
      return exhaustive;
    }
  }
}
