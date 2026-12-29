// A Markdown body in the rich text editor: shown as formatted text, written back as
// Markdown that keeps every block the person did not touch (markdownBlocks.ts reads
// it, markdownWrite.ts writes it). Blocks the editor cannot model are shown as their
// own source, labelled, and edited as text. The whole body as it is written is the
// `{}` on the field's label (cms/RichFieldFrame.tsx), or the Instructions view's Source.
import { useMemo, useRef } from 'react';
import { assert } from '../../shared/core/assert';
import { useAssetListing } from './AssetField';
import { sourceCandidates } from './AssetThumb';
import HtmlField from './HtmlField';
import type { RichImages } from './HtmlImages';
import { imageEntryOf, imageResolver } from './richTextImages';
import { markdownHTML, parseMarkdown, type MarkdownReadOptions } from './markdownBlocks';
import { markdownFromHTML } from './markdownWrite';
import type { RichBody } from './RichBodyTools';
import { MARKDOWN_CAPABILITIES, type RichCapabilities } from './richTextFormat';

interface Props {
  readonly value: string;
  readonly label?: string | undefined;
  /** `gfm` shows tables and task list items (the Instructions panel); the CMS reads CommonMark. */
  readonly extensions?: MarkdownReadOptions['extensions'] | undefined;
  /**
   * The project the body is a file of, and its folder in it: images are then shown, chosen and written relative to
   * that folder. Absent for Markdown that is no project file, which holds no new images.
   */
  readonly project?: { readonly path: string; readonly folder: string } | undefined;
  /** What the body's format holds (richTextFormat.ts); plain Markdown when absent. */
  readonly capabilities?: RichCapabilities | undefined;
  readonly onChange: (value: string) => void;
}

export default function MarkdownField(props: Props) {
  return props.project === undefined ? (
    <MarkdownEditor {...props} images={undefined} astroVersion={undefined} />
  ) : (
    <ProjectMarkdownEditor {...props} project={props.project} />
  );
}

function ProjectMarkdownEditor(props: Props & { readonly project: NonNullable<Props['project']> }) {
  const { path, folder } = props.project;
  // The listing names the installed Astro, which decides the `<Image />` settings offered (astroImageSettings.ts).
  const { entries, astroVersion } = useAssetListing(path);
  const images = useMemo<RichImages>(
    () => ({
      folder,
      resolve: imageResolver(folder, entries, (entry) => sourceCandidates(entry.abs)[0]),
      relOf: (address) => imageEntryOf(address, folder, entries)?.rel ?? '',
    }),
    [folder, entries],
  );
  return <MarkdownEditor {...props} images={images} astroVersion={astroVersion} />;
}

function MarkdownEditor({
  value,
  label,
  extensions = 'commonmark',
  images,
  capabilities = MARKDOWN_CAPABILITIES,
  astroVersion,
  project,
  onChange,
}: Props & { readonly images: RichImages | undefined; readonly astroVersion: string | undefined }) {
  const format = capabilities.format === 'mdx' ? 'mdx' : 'md';
  const parsed = useMemo(() => parseMarkdown(value, { extensions, format }), [value, extensions, format]);
  // GFM's tools where the body reads GFM (Astro's Markdown and MDX; Markdoc has no task lists or footnotes), and the
  // optimized image where the format holds components (MDX), as richTextFormat.ts says.
  const scope = useMemo(
    () => ({ gfm: extensions === 'gfm' && capabilities.format !== 'mdoc', mdx: capabilities.features.has('component'), astroVersion }),
    [extensions, capabilities, astroVersion],
  );
  // The Markdown this field last wrote and the HTML it came from: while the value is
  // still that Markdown, the editor keeps its own HTML, so writing never moves the caret.
  const emitted = useRef<{ readonly markdown: string; readonly html: string }>();
  const own = emitted.current?.markdown === value ? emitted.current.html : undefined;
  const html = own ?? markdownHTML(parsed);
  assert(value === '' || html !== '' || parsed.blocks.length === 0, 'A body with blocks shows them');
  const folder = project?.folder;
  const body = useMemo<RichBody>(() => ({ capabilities, folder }), [capabilities, folder]);
  return (
    <HtmlField
      value={html}
      label={label}
      images={images}
      pasteAs="markdown"
      body={body}
      markdown={scope}
      onChange={(next) => {
        const markdown = markdownFromHTML(next, parsed, document);
        emitted.current = { markdown, html: next };
        if (markdown !== value) {
          onChange(markdown);
        }
      }}
    />
  );
}
