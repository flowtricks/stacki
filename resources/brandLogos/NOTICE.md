# Brand logos

Brand marks drawn beside a product's name: the robots.txt editor's crawler rows (owner request, 2026-12-02). Brand
marks are an owner-approved exception to "Central icons only" (docs/central-icons.md): Central has no mark for most
companies, and a company is best named by its own.

- Source: simple-icons 16.37.0 (`icons/<slug>.svg`), copied 2026-12-02 from the npm package's tarball.
- Licence: CC0 1.0 (`LICENSE.md`, copied unchanged). Trademarks: see `DISCLAIMER.md`, copied unchanged. The marks
  belong to their owners and are used only to identify each product.
- One change per file: the brand colour from simple-icons' `data/simple-icons.json` is written as the `fill` of the
  `<svg>` element. Each file is one `<title>` and one `<path>` in a 24 x 24 viewBox, with no script, handler,
  `foreignObject` or external reference (`test/renderer/ui/brandLogos.test.js` holds it).
- Why vendored, not a dependency: 9 small files (under 10 KB) against a package of thousands of icons (AGENTS.md
  section 17).
- Why here and not in src/: the source tree holds code only, and the renderer imports only from src/ and shared/. The
  files live here as the record of what was copied; `src/ui/brandLogos/brandLogoPaths.ts` holds each file's path data
  byte for byte (the test checks it). `BrandLogo` draws a mark as an `<img>` whose address is a data URL made from that
  path and the brand colour: never injected as markup, never fetched.
- Not in simple-icons 16.37.0, so shown with a Central icon instead: Microsoft Bing, OpenAI (GPTBot, OAI-SearchBot,
  ChatGPT-User) and Common Crawl.
- To add one: copy `icons/<slug>.svg` from the same release, add its brand colour as `fill`, copy its path into
  `brandLogoPaths.ts`, and add the slug to `src/ui/brandLogos/brandLogoTable.ts`. Only marks simple-icons has; never
  draw one.
- The Packages screen (branch feat/packages-redesign) vendors its own marks the same way in
  `resources/packageLogos/`; the two sets are meant to become this one folder.
