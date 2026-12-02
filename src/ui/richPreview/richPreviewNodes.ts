// The shapes and bounds of a rich preview, shared by the builder
// (richPreviewBuilder.ts), the model (richPreviewModel.ts) and the component
// that draws it (RichPreview.tsx). A preview is a tree of these few kinds and
// nothing else: every kind is drawn as one fixed element.

export const RICH_PREVIEW_LIMITS = {
  /** Characters of a value read for its preview; one line shows far fewer. */
  inputCharsMax: 16_384,
  /** Nodes in one preview's tree. */
  nodesMax: 1024,
  /** How deep formatting nests before deeper tags are read as plain words. */
  depthMax: 16,
  /** Characters of the plain words kept for a tooltip. */
  plainCharsMax: 1000,
} as const satisfies Record<string, number>;

export type PreviewMark = 'italic' | 'bold' | 'underline' | 'strike' | 'code' | 'sup' | 'sub' | 'link';

export type PreviewNode =
  | { readonly kind: 'text'; readonly text: string }
  | { readonly kind: 'mark'; readonly mark: PreviewMark; readonly children: readonly PreviewNode[] }
  | { readonly kind: 'break' }
  | { readonly kind: 'image'; readonly alt: string }
  /** An element the preview does not draw (a component, an unknown tag), named in a neutral chip. */
  | { readonly kind: 'chip'; readonly name: string };

export interface RichPreviewModel {
  readonly nodes: readonly PreviewNode[];
  /** The words alone, breaks as new lines, for a tooltip or a copy. */
  readonly plain: string;
  /** True when a bound cut the value short. */
  readonly clipped: boolean;
}
