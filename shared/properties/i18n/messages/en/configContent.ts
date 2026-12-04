// English `configContent` strings: the Config screen's words for the "Images", "Markdown and MDX" and "Languages"
// options (shared/properties/configOptions/curatedContent.ts). Alphabetical.
import type { CatalogOf } from '../../../../core/i18n/catalog';

export const messages = {
  'configContent.breakpoints': 'Image widths',
  'configContent.breakpointsHelp': 'The widths, in pixels, Astro makes of each responsive image. Type a width and press Enter.',
  'configContent.codeTheme': 'Code block theme',
  'configContent.codeThemeHelp': 'The color theme for code in Markdown, like github-dark or nord.',
  'configContent.codeWrap': 'Wrap long code lines',
  'configContent.codeWrapHelp': 'Wraps long lines in code blocks instead of scrolling sideways.',
  'configContent.domains': 'Language domains',
  'configContent.domainsHelp': 'A web address per language, like fr → https://fr.example.com. Needs pages made on request.',
  'configContent.fallback': 'Fallback languages',
  'configContent.fallbackHelp': 'Which language shows when a page isn’t translated yet, like fr → en.',
  'configContent.fallbackType': 'Untranslated pages',
  'configContent.fallbackType.redirect': 'Send to the fallback page',
  'configContent.fallbackType.rewrite': 'Show the fallback at the same address',
  'configContent.fallbackTypeHelp': 'What visitors get for a page that has no translation in their language.',
  'configContent.gfm': 'GitHub-style Markdown',
  'configContent.gfmHelp': 'Tables, task lists, strikethrough and links written as plain addresses.',
  'configContent.imageService': 'Image service',
  'configContent.imageServiceHelp': 'The tool that resizes images. Written as code.',
  'configContent.objectFit': 'Default image fit',
  'configContent.objectFitHelp': 'How images fill their box when a page doesn’t say: cover crops, contain shows all of it.',
  'configContent.objectPosition': 'Default image position',
  'configContent.objectPositionHelp': 'Which part of an image stays in view when it’s cropped, like center or top.',
  'configContent.processSvg': 'Resize SVG images',
  'configContent.processSvgHelp': 'Lets Astro’s image tools process SVG files. Only turn it on for SVGs you trust.',
  'configContent.redirectToDefault': 'Send / to the default language',
  'configContent.redirectToDefaultHelp': 'Visitors to the home page go to the default language’s home, like /en/.',
  'configContent.rehypePlugins': 'Rehype plugins',
  'configContent.rehypePluginsHelp': 'Tools that change the HTML made from Markdown. Written as code.',
  'configContent.remarkPlugins': 'Remark plugins',
  'configContent.remarkPluginsHelp': 'Tools that change Markdown before it becomes HTML. Written as code.',
  'configContent.remotePatterns': 'Image address patterns',
  'configContent.remotePatternsHelp':
    'Web addresses whose images Astro may resize, by pattern: *.example.com takes every subdomain, /images/** every path under /images/.',
  'configContent.smartypants': 'Smart punctuation',
  'configContent.smartypantsHelp': 'Turns straight quotes into curly ones, -- into dashes and ... into an ellipsis.',
  'configContent.syntaxHighlight': 'Code highlighter',
  'configContent.syntaxHighlightHelp': 'Which tool colors code in Markdown. Written as code.',
} as const satisfies CatalogOf<`configContent.${string}`>;

export type MessageKey = keyof typeof messages;
