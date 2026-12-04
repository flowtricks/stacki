# Brand logos

The app's one set of brand marks, drawn beside a product's name: the robots.txt editor's crawler rows and the Packages
screen's rows (owner requests, 2026-12-02; docs/seo-editors.md, docs/packages-screen.md). Brand marks are an
owner-approved exception to "Central icons only" (docs/central-icons.md): Central has no mark for most companies, and a
company is best named by its own. The Packages screen's marks were vendored separately in `resources/packageLogos/` at
first and were moved here unchanged so there is one folder, one table and one drawing rule.

- Source: simple-icons 16.37.0 (`icons/<slug>.svg`), copied 2026-12-02 from the npm package's tarball; except
  `lenis.svg`, supplied by the owner for Lenis (2026-12-02), copied unchanged (its own 38 x 38 box); `openai.svg`,
  supplied by the owner for OpenAI (2026-12-02), copied unchanged (its own box, white, as the owner wants it); and
  `bing.svg`, supplied by the owner for Microsoft Bing (2026-12-02) as an A4 page holding one gradient polygon: the
  page's box is cropped to a square around the mark and the polygon written as the same points in path form, its
  coordinates and gradient unchanged.
- Licence: CC0 1.0 (`LICENSE.md`, copied unchanged). Trademarks: see `DISCLAIMER.md`, copied unchanged. The marks
  belong to their owners and are used only to identify each product or package.
- `lenis.svg`, `openai.svg` and `bing.svg` licence: owner-supplied, not simple-icons and not CC0; used with the
  owner's permission only to identify Lenis, OpenAI's crawlers and Bing's crawler. They are drawn like the others, on
  the dark tile under the same colour rule (OpenAI's white reads on it as is); Bing keeps its gradient, each stop in
  the colour the rule picks for it, so its darker blue is lightened just enough to read.
- One change per simple-icons file: the brand colour from simple-icons' `data/simple-icons.json` is written as the
  `fill` of the `<svg>` element. Each such file is one `<title>` and one `<path>` in a 24 x 24 viewBox, with no script,
  handler, `foreignObject` or external reference (`test/renderer/ui/brandLogos.test.js` holds it, and holds each
  owner-supplied file to one path in its own box, Bing's with its one gradient).
- Why vendored, not a dependency: 54 small files (under 128 KB) against a package of thousands of icons (AGENTS.md
  section 17).
- Why here and not in src/: the source tree holds code only, and the renderer imports only from src/ and shared/. The
  files live here as the record of what was copied; `src/ui/brandLogos/brandLogoPaths.ts` holds each file's path data
  byte for byte (the test checks it). `BrandLogo` draws a mark as an `<img>` whose address is a data URL made from that
  path and the colour `src/ui/logoTile.ts` picks for the one dark tile: never injected as markup, never fetched.
- `bunnydotnet.svg` (simple-icons 16.37.0, copied 2026-12-03) marks Bunny Fonts in the Fonts screen's provider lists
  (`src/features/fonts/fontProviderLogos.tsx`). Google Fonts, Fontsource and Fontshare are drawn from their own sites' marks,
  kept in `resources/fontProviderLogos/` (its NOTICE.md).
- Not in simple-icons 16.37.0 and not supplied, so shown with a Central icon instead: Common Crawl; Adobe Fonts (Adobe's
  trademark guidelines forbid its logos in third-party software without a written licence).
- To add one: copy `icons/<slug>.svg` from the same release, add its brand colour as `fill`, copy its path into
  `brandLogoPaths.ts`, and add the slug, title and colour to `src/ui/brandLogos/brandLogoTable.ts`. Then map it where
  it is used: crawlers in `src/features/robots/crawlerLogos.ts`, package names in
  `src/features/packages/packageLogoTable.ts`. Only marks simple-icons has, or a file the owner supplies; never draw
  one.
