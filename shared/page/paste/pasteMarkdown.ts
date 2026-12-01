// Pasted Markdown as the HTML the Markdown editor shows, which is what a paste is then read from. The canvas's preload
// and the rich text field read Markdown the same way.
import { markdownHTML, parseMarkdown } from '../markdownRead';

export function pastedMarkdownHTML(markdown: string): string {
  return markdownHTML(parseMarkdown(markdown, { extensions: 'gfm' }));
}
