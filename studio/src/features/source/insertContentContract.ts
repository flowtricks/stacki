import { INSERT_TAGS } from '../../../vendor/stacki/src/editor/elementSchemas';
import { record, string } from '../../shared/validation';

export type InsertContent =
  | { readonly type: 'element'; readonly tag: string }
  | { readonly type: 'astroAsset'; readonly name: 'Image' | 'Picture' }
  /** One of the project's SVG files, under the name and path the page imports it by (quickInsertPlan.ts works both out). */
  | { readonly type: 'svgFile'; readonly name: string; readonly importPath: string }
  | {
      readonly type: 'map' | 'cond' | 'text' | 'comment' | 'expr' | 'doctype' | 'style' | 'script';
    };

export function parseInsertContent(input: unknown): InsertContent {
  const value = record(input);
  const type = string(value['type'], 20);
  if (type === 'element') {
    const tag = string(value['tag'], 30);
    if (!INSERT_TAGS.includes(tag) && tag !== 'slot') {
      throw new Error('Invalid HTML element');
    }
    return { type, tag };
  }
  if (type === 'astroAsset' && (value['name'] === 'Image' || value['name'] === 'Picture')) {
    return { type, name: value['name'] };
  }
  if (type === 'svgFile') {
    const name = string(value['name'], 100);
    const importPath = string(value['importPath'], 1000);
    // Both are written into the page's code: a component's name, and one line's string that names an SVG file.
    if (!/^[A-Z][A-Za-z0-9_$]*$/.test(name)) {
      throw new Error('Invalid SVG component name');
    }
    if (!/^[^"'`\\\p{Cc}?#]+\.svg$/u.test(importPath)) {
      throw new Error('Invalid SVG import');
    }
    return { type, name, importPath };
  }
  if (
    type === 'map' ||
    type === 'cond' ||
    type === 'text' ||
    type === 'comment' ||
    type === 'expr' ||
    type === 'doctype' ||
    type === 'style' ||
    type === 'script'
  ) {
    return { type };
  }
  throw new Error('Invalid insert choice');
}
