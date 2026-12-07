// The recommended audits: the one catalog the lint-audits feature keeps (owner's decision, docs/lint-audits.md). A
// short, opinionated set per tool that covers the ground of Stacki's built-in checks where the tools can. Each entry is
// a rule the pinned tool or plugin really has (verified against the versions in LINT_TOOL_PACKAGES, see the doc), a
// plain title, one sentence on why it matters, the entry it writes, and the packages it needs. Each is addable alone:
// no two entries share a rule id. Nothing here describes a rule the project already has; those come from the tools.
import type { Data } from '../../core/boundary';
import type { LintCategory, LintFindingSeverity, LintPackage, LintTool } from './lintAuditsTypes';

export interface RecommendedAudit {
  readonly id: string;
  readonly tool: LintTool;
  readonly ruleId: string;
  readonly title: string;
  readonly why: string;
  readonly category: LintCategory;
  readonly severity: LintFindingSeverity;
  /** The options after the severity, as the tool's config writes them. */
  readonly options: readonly Data[];
  /** Package names this entry needs besides the tool itself (LINT_TOOL_PACKAGES holds their versions). */
  readonly needs: readonly string[];
  /** Stylelint plugins the include file must load for this rule (its `plugins` entry). */
  readonly stylelintPlugins: readonly string[];
}

/** The versions an install pins, exact. Verified on 2026-12-06 against the npm registry and each package's docs. */
export const LINT_TOOL_PACKAGES: Readonly<Record<string, string>> = {
  eslint: '10.16.0',
  'eslint-plugin-astro': '3.2.3',
  // eslint-plugin-jsx-a11y 6.10.2 declares ESLint <= 9; the drop-in fork supports ESLint 10, and eslint-plugin-astro's
  // accessibility rules accept either (its README, "A11Y Extension Rules").
  'eslint-plugin-jsx-a11y-x': '0.2.1',
  stylelint: '18.2.0',
  // Reads the `<style>` blocks of .astro files for Stylelint (the include file's `customSyntax` override).
  'postcss-html': '2.0.1',
  'stylelint-declaration-strict-value': '1.13.0',
  '@lhci/cli': '0.16.1',
};

/** The package that is the tool itself. */
export const LINT_TOOL_PACKAGE: Readonly<Record<LintTool, string>> = {
  eslint: 'eslint',
  stylelint: 'stylelint',
  lighthouse: '@lhci/cli',
};

const ASTRO = ['eslint-plugin-astro'] as const;
const ASTRO_ACCESSIBILITY = ['eslint-plugin-astro', 'eslint-plugin-jsx-a11y-x'] as const;
const ASTRO_STYLES = ['postcss-html'] as const;

function eslint(
  id: string,
  ruleId: string,
  severity: LintFindingSeverity,
  title: string,
  why: string,
  needs: readonly string[],
  category: LintCategory,
): RecommendedAudit {
  return { id, tool: 'eslint', ruleId, title, why, category, severity, options: [], needs, stylelintPlugins: [] };
}

function accessible(id: string, rule: string, severity: LintFindingSeverity, title: string, why: string): RecommendedAudit {
  return eslint(id, `astro/jsx-a11y/${rule}`, severity, title, why, ASTRO_ACCESSIBILITY, 'accessibility');
}

function stylelint(
  id: string,
  ruleId: string,
  severity: LintFindingSeverity,
  options: readonly Data[],
  title: string,
  why: string,
  plugins: readonly string[] = [],
): RecommendedAudit {
  return { id, tool: 'stylelint', ruleId, title, why, category: 'css', severity, options, needs: [...ASTRO_STYLES, ...plugins], stylelintPlugins: plugins };
}

function lighthouse(
  id: string,
  ruleId: string,
  severity: LintFindingSeverity,
  options: Readonly<Record<string, Data>>,
  category: LintCategory,
  title: string,
  why: string,
): RecommendedAudit {
  return { id, tool: 'lighthouse', ruleId, title, why, category, severity, options: [options], needs: [], stylelintPlugins: [] };
}

export const RECOMMENDED_AUDITS: readonly RecommendedAudit[] = [
  // ESLint: accessibility in .astro markup (eslint-plugin-astro's jsx-a11y rules), then code that ships to visitors.
  accessible(
    'image-alt-text',
    'alt-text',
    'error',
    'Images have alt text',
    'Screen readers read the alt text aloud; without it a blind visitor misses the picture.',
  ),
  accessible(
    'link-has-text',
    'anchor-has-content',
    'error',
    'Links have text',
    'A link with nothing inside is announced as just "link", so nobody knows where it goes.',
  ),
  accessible(
    'link-goes-somewhere',
    'anchor-is-valid',
    'warning',
    'Links go somewhere',
    'A link without a real address cannot be opened in a new tab, shared or followed by search engines.',
  ),
  accessible('heading-has-text', 'heading-has-content', 'error', 'Headings have text', 'Empty headings break the outline screen-reader users jump through.'),
  accessible(
    'iframe-has-title',
    'iframe-has-title',
    'error',
    'Embeds have a title',
    'A title tells screen-reader users what an embedded video or map is before they enter it.',
  ),
  accessible(
    'no-positive-tabindex',
    'tabindex-no-positive',
    'error',
    'No forced tab order',
    'A positive tabindex makes the keyboard jump around the page out of reading order.',
  ),
  accessible(
    'aria-props-valid',
    'aria-props',
    'error',
    'ARIA attributes are real',
    'A misspelled aria- attribute does nothing, so the help it was meant to give never arrives.',
  ),
  accessible('aria-role-valid', 'aria-role', 'error', 'Roles are real', 'An unknown role hides what an element is from assistive technology.'),
  accessible(
    'role-has-required-props',
    'role-has-required-aria-props',
    'error',
    'Roles have what they need',
    'A role such as checkbox needs its state (aria-checked) or it cannot be used.',
  ),
  accessible('no-autofocus', 'no-autofocus', 'warning', 'No automatic focus', 'Jumping focus on load disorients screen-reader and keyboard users.'),
  accessible(
    'page-has-language',
    'html-has-lang',
    'error',
    'The page says its language',
    'Screen readers pick their voice and pronunciation from the page language.',
  ),
  accessible(
    'language-is-valid',
    'lang',
    'error',
    'Languages are real codes',
    'A made-up language code makes screen readers read the page with the wrong voice.',
  ),
  accessible(
    'hidden-not-focusable',
    'no-aria-hidden-on-focusable',
    'error',
    'Hidden things take no focus',
    'Keyboard users land on an element screen readers say is not there.',
  ),
  accessible(
    'label-has-field',
    'label-has-associated-control',
    'warning',
    'Labels belong to a field',
    'A label tied to its field is read with it and makes the field easier to click.',
  ),
  accessible(
    'video-has-captions',
    'media-has-caption',
    'warning',
    'Videos have captions',
    'Captions let deaf visitors, and anyone with the sound off, follow a video.',
  ),
  accessible('no-redundant-roles', 'no-redundant-roles', 'warning', 'No repeated roles', 'Repeating the role a tag already has adds noise for no gain.'),
  accessible(
    'no-focus-on-static',
    'no-noninteractive-tabindex',
    'warning',
    'Only controls take focus',
    'Tab stops on plain text make keyboard users press Tab more to reach real controls.',
  ),
  accessible(
    'click-has-key',
    'click-events-have-key-events',
    'warning',
    'Clicks work from the keyboard',
    'Something that only reacts to a mouse click cannot be used by keyboard users.',
  ),
  accessible('no-distracting-elements', 'no-distracting-elements', 'error', 'No marquee or blink', 'Moving text is hard to read and can trigger seizures.'),
  accessible(
    'table-scope-valid',
    'scope',
    'warning',
    'Table headers are marked right',
    'The scope attribute only works on header cells; elsewhere it confuses screen readers.',
  ),
  eslint(
    'no-set-html',
    'astro/no-set-html-directive',
    'warning',
    'No raw HTML injection',
    'set:html writes markup without escaping it, which can let someone run scripts on the page.',
    ASTRO,
    'code',
  ),
  eslint(
    'no-conflicting-content',
    'astro/no-conflict-set-directives',
    'error',
    'One source of content',
    'An element with set:html or set:text and children shows only one of them.',
    ASTRO,
    'code',
  ),
  eslint(
    'no-browser-dialogs',
    'no-alert',
    'error',
    'No browser pop-ups',
    'alert, confirm and prompt block the page and cannot be styled to match the site.',
    [],
    'code',
  ),
  eslint('no-debugger', 'no-debugger', 'error', 'No debugger left in', 'A debugger statement stops the page for anyone with developer tools open.', [], 'code'),
  eslint('no-eval', 'no-eval', 'error', 'No eval', 'eval runs text as code, a common way for attackers to get in.', [], 'code'),
  eslint(
    'no-console',
    'no-console',
    'warning',
    'No console messages',
    'Leftover console messages clutter visitors’ consoles and can leak details.',
    [],
    'code',
  ),

  // Stylelint: design tokens and CSS that stays maintainable; .astro <style> blocks are read through postcss-html.
  stylelint(
    'no-hex-colours',
    'color-no-hex',
    'warning',
    [true],
    'Colours come from variables',
    'A colour written as hex skips the palette, so a brand change misses it.',
  ),
  stylelint(
    'no-raw-colour-functions',
    'function-disallowed-list',
    'warning',
    [['rgb', 'rgba', 'hsl', 'hsla', 'hwb', 'lab', 'lch', 'oklab', 'oklch']],
    'Colour functions use variables',
    'rgb(), hsl() and friends written by hand drift from the palette; a colour variable keeps them in step.',
  ),
  stylelint('no-named-colours', 'color-named', 'warning', ['never'], 'No named colours', 'Names like red or navy are rarely the brand’s exact colour.'),
  stylelint(
    'sizes-use-variables',
    'scale-unlimited/declaration-strict-value',
    'warning',
    [
      ['/^(margin|padding|gap|row-gap|column-gap)/', 'font-size', 'line-height', 'letter-spacing', 'border-radius'],
      { ignoreValues: ['0', 'auto', 'inherit', 'initial', 'unset', 'none', 'normal'] },
    ],
    'Spacing and type sizes use variables',
    'Spacing and type set from variables stay on the design system’s scale.',
    ['stylelint-declaration-strict-value'],
  ),
  stylelint(
    'z-index-uses-variables',
    'declaration-property-value-allowed-list',
    'warning',
    [{ 'z-index': ['/var\\(/', 'auto', '0', '-1'] }],
    'Layer order (z-index) uses variables',
    'A hard-coded z-index starts a numbers race; named layers keep the stacking order readable.',
  ),
  stylelint(
    'no-important',
    'declaration-no-important',
    'warning',
    [true],
    'No !important',
    '!important wins every fight, so the next change has to shout even louder.',
  ),
  stylelint(
    'no-duplicate-properties',
    'declaration-block-no-duplicate-properties',
    'error',
    [true],
    'Each property is set once',
    'When a rule sets a property twice, only the last one counts and the first is a mistake.',
  ),
  stylelint(
    'no-duplicate-selectors',
    'no-duplicate-selectors',
    'warning',
    [true],
    'Each selector is written once',
    'The same selector in two places splits one element’s style across the file.',
  ),
  stylelint(
    'no-id-selectors',
    'selector-max-id',
    'warning',
    [0],
    'Style with classes, not ids',
    'An id selector outranks every class, which makes the element hard to restyle.',
  ),
  stylelint(
    'font-has-fallback',
    'font-family-no-missing-generic-family-keyword',
    'error',
    [true],
    'Fonts have a fallback',
    'Without serif or sans-serif at the end, a font that fails to load falls back to the browser’s default.',
  ),
  stylelint(
    'no-vendor-prefixes',
    'property-no-vendor-prefix',
    'warning',
    [true],
    'No vendor prefixes',
    'Browsers no longer need -webkit- and friends for these; the build adds any that are still needed.',
  ),
  stylelint(
    'shallow-nesting',
    'max-nesting-depth',
    'warning',
    [5],
    'Nesting stays shallow',
    'Deeply nested rules make long, fragile selectors that are hard to override.',
  ),

  // Lighthouse CI (Lighthouse 13): category scores, then the measurements behind them. On demand only: it needs Chrome.
  lighthouse(
    'performance-score',
    'categories:performance',
    'warning',
    { minScore: 0.9 },
    'performance',
    'Speed score of 90 or more',
    'Slow pages lose visitors and rank lower in search.',
  ),
  lighthouse(
    'accessibility-score',
    'categories:accessibility',
    'error',
    { minScore: 0.9 },
    'accessibility',
    'Accessibility score of 90 or more',
    'Everyone, including people using assistive technology, can use the site.',
  ),
  lighthouse(
    'seo-score',
    'categories:seo',
    'error',
    { minScore: 0.9 },
    'seo',
    'SEO score of 90 or more',
    'Search engines can read, understand and list every page.',
  ),
  lighthouse(
    'best-practices-score',
    'categories:best-practices',
    'warning',
    { minScore: 0.9 },
    'best-practices',
    'Best practices score of 90 or more',
    'Covers HTTPS, console errors, image proportions and other quality basics.',
  ),
  lighthouse(
    'largest-paint',
    'largest-contentful-paint',
    'warning',
    { maxNumericValue: 2500 },
    'performance',
    'Main content shows within 2.5 s',
    'Visitors judge a page by how fast its biggest element appears.',
  ),
  lighthouse(
    'layout-shift',
    'cumulative-layout-shift',
    'warning',
    { maxNumericValue: 0.1 },
    'performance',
    'Nothing jumps while loading',
    'Content that moves as the page loads makes people click the wrong thing.',
  ),
  lighthouse(
    'blocking-time',
    'total-blocking-time',
    'warning',
    { maxNumericValue: 200 },
    'performance',
    'The page responds quickly',
    'Long scripts freeze the page so taps and clicks wait.',
  ),
  lighthouse(
    'page-weight',
    'total-byte-weight',
    'warning',
    { maxNumericValue: 1_600_000 },
    'performance',
    'Page weighs under 1.6 MB',
    'Heavy pages are slow and costly on phone data.',
  ),
  lighthouse(
    'render-blocking',
    'render-blocking-insight',
    'warning',
    { minScore: 1 },
    'performance',
    'Nothing blocks the first paint',
    'Stylesheets and scripts that load first hold back everything the visitor sees.',
  ),
  lighthouse(
    'image-delivery',
    'image-delivery-insight',
    'warning',
    { minScore: 1 },
    'performance',
    'Images are sized and compressed',
    'Oversized or old-format images are the most common cause of slow pages.',
  ),
  lighthouse(
    'font-display',
    'font-display-insight',
    'warning',
    { minScore: 1 },
    'performance',
    'Text shows while fonts load',
    'Without font-display, text stays invisible until the web font arrives.',
  ),
  lighthouse(
    'unused-scripts',
    'unused-javascript',
    'warning',
    { maxLength: 0 },
    'performance',
    'No unused JavaScript',
    'Script nobody runs still has to be downloaded and read.',
  ),
  lighthouse(
    'third-parties',
    'third-parties-insight',
    'warning',
    { minScore: 1 },
    'performance',
    'Third-party scripts stay light',
    'Chat widgets, trackers and embeds often cost more speed than the page itself.',
  ),
  lighthouse(
    'meta-description',
    'meta-description',
    'error',
    { minScore: 1 },
    'seo',
    'Pages have a description',
    'Search results show the description under the title; without one they make one up.',
  ),
  lighthouse(
    'document-title',
    'document-title',
    'error',
    { minScore: 1 },
    'seo',
    'Pages have a title',
    'The title is the headline in search results and the name of the browser tab.',
  ),
  lighthouse(
    'link-text',
    'link-text',
    'warning',
    { minScore: 1 },
    'seo',
    'Links say where they go',
    '"Click here" tells search engines and screen readers nothing about the page behind it.',
  ),
  lighthouse(
    'image-alt',
    'image-alt',
    'error',
    { minScore: 1 },
    'accessibility',
    'Images have alt text (rendered)',
    'Checks the page as it is served, including images that components add.',
  ),
  lighthouse(
    'colour-contrast',
    'color-contrast',
    'error',
    { minScore: 1 },
    'accessibility',
    'Text has enough contrast',
    'Low-contrast text is hard to read for many people, especially on phones outdoors.',
  ),
  lighthouse(
    'is-crawlable',
    'is-crawlable',
    'warning',
    { minScore: 1 },
    'seo',
    'Search engines may list the page',
    'A stray noindex keeps a page out of search results entirely.',
  ),
  lighthouse(
    'canonical',
    'canonical',
    'warning',
    { minScore: 1 },
    'seo',
    'The canonical address is valid',
    'A broken canonical link can send search engines to the wrong page.',
  ),
  lighthouse(
    'viewport',
    'meta-viewport',
    'error',
    { minScore: 1 },
    'accessibility',
    'The page fits phone screens',
    'Without a viewport tag, phones show a shrunken desktop page.',
  ),
];

export function recommendedAudit(id: string): RecommendedAudit | undefined {
  return RECOMMENDED_AUDITS.find((entry) => entry.id === id);
}

export function recommendedFor(tool: LintTool, ruleId: string): RecommendedAudit | undefined {
  return RECOMMENDED_AUDITS.find((entry) => entry.tool === tool && entry.ruleId === ruleId);
}

/** Every package the given entries need, the tool itself first, each once, at its pinned version. */
export function packagesFor(tool: LintTool, entries: readonly RecommendedAudit[]): readonly LintPackage[] {
  const names = [LINT_TOOL_PACKAGE[tool], ...entries.flatMap((entry) => entry.needs)];
  const unique = [...new Set(names)];
  return unique.map((name) => {
    const version = LINT_TOOL_PACKAGES[name];
    if (version === undefined) {
      throw new Error(`Lint audits: ${name} has no pinned version`);
    }
    return { name, version };
  });
}
