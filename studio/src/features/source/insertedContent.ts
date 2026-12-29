// The node a palette pick writes, apart from the writer (insertContent.ts) so the browser can
// build the same node for the canvas stand-in shown before the write (QuickInsert.tsx,
// shared/page/canvasInsert.ts): the stand-in and the rendered node then agree. Pure.
import { VOID_TAGS } from '../../../vendor/stacki/src/editor/elementSchemas';
import { SVG_STARTER_PROPS, SVG_STARTER_SHAPE } from '../../../vendor/stacki/src/editor/svgStarter';
import type { InsertContent } from './insertContentContract';
import type { ParserNode } from './source';

/** The node the canvas stands in for a pick; an Astro asset stands in as its component. */
export function insertedContentPreview(content: InsertContent): ParserNode {
  if (content.type === 'svgFile') {
    return svgFileComponent(content.name);
  }
  return content.type === 'astroAsset' ? { kind: 'component', name: content.name, props: {}, children: undefined } : insertedContentNode(content);
}

/** An SVG file's component: self-closing, with the file's own attributes until the person sets some. */
export function svgFileComponent(name: string): ParserNode {
  return { kind: 'component', name, props: {}, children: undefined };
}

export function insertedContentNode(content: Exclude<InsertContent, { readonly type: 'astroAsset' | 'svgFile' }>): ParserNode {
  switch (content.type) {
    case 'element': {
      if (content.tag === 'svg') {
        // An empty `<svg>` draws nothing, so a new one starts with a shape, as on Desktop.
        const shape: ParserNode = { kind: 'element', name: SVG_STARTER_SHAPE.name, props: { ...SVG_STARTER_SHAPE.props }, children: undefined };
        return { kind: 'element', name: 'svg', props: { ...SVG_STARTER_PROPS }, children: [shape] };
      }
      const text = /^h[1-6]$/.test(content.tag) ? 'Heading' : content.tag === 'p' ? PARAGRAPH : '';
      return {
        kind: 'element',
        name: content.tag,
        props: {},
        children: VOID_TAGS.has(content.tag) ? undefined : text ? [{ kind: 'text', value: text }] : [],
      };
    }
    case 'map':
      return { kind: 'map', head: '[].map((item) => (', children: [] };
    case 'cond':
      return {
        kind: 'cond',
        op: '&&',
        test: 'true',
        children: [{ kind: 'branch', name: 'then', children: [] }],
      };
    case 'text':
      // i18n-ignore: starter content written into the person's page, not interface text.
      return { kind: 'text', value: 'Text' };
    case 'comment':
      return { kind: 'comment', value: ' Comment ' };
    case 'expr':
      return { kind: 'expr', value: '{/* code */}' };
    case 'doctype':
      return { kind: 'raw-line', value: '<!doctype html>' };
    case 'style':
    case 'script':
      return { kind: 'raw', name: content.type, props: {}, inner: '' };
  }
}
const PARAGRAPH =
  'Lorem ipsum dolor sit amet, consectetur adipiscing elit. Suspendisse varius ' +
  'enim in eros elementum tristique. Duis cursus, mi quis viverra ornare, eros ' +
  'dolor interdum nulla, ut commodo diam libero vitae erat. Aenean faucibus nibh ' +
  'et justo cursus id rutrum lorem imperdiet. Nunc ut sem vitae risus tristique ' +
  'posuere.';
