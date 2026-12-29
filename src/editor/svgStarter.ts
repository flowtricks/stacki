// What a new `<svg>` starts with. An empty one draws nothing, so an inserted tag would be an invisible box; this is a
// circle to see and replace. It is the person's starter content, like a new heading's words, not an icon of Stacki's.
// `currentColor` makes it follow the text color around it, and rem sizes it in any project: a px width would be wrong
// in a Lumos one, and with no size at all an SVG with a viewBox grows to the full width of its parent.
import type { Attr } from '../../shared/page/pageNode';

const text = (value: string): Attr => ({ type: 'string', value });

/** The attributes of a new `<svg>`, in the order they are written. */
export const SVG_STARTER_PROPS: Readonly<Record<string, Attr>> = {
  viewBox: text('0 0 24 24'),
  width: text('1.5rem'),
  height: text('1.5rem'),
  fill: text('currentColor'),
};

/** The one shape inside it. */
export const SVG_STARTER_SHAPE: { readonly name: string; readonly props: Readonly<Record<string, Attr>> } = {
  name: 'circle',
  props: { cx: text('12'), cy: text('12'), r: text('10') },
};
