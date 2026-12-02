# Package logos

Brand marks for the Packages screen's rows (owner request, 2026-12-02; see docs/packages-screen.md).

- Source: simple-icons 16.37.0 (`icons/<slug>.svg`), copied 2026-12-02 from the npm package's tarball; except
  `lenis.svg`, supplied by the owner for Lenis (2026-12-02), copied unchanged (its own 38 x 38 box).
- `lenis.svg` licence: owner-supplied, not simple-icons and not CC0; used with the owner's permission only to
  identify the Lenis package. It is drawn like the others, on the dark tile under the same colour rule.
- Licence: CC0 1.0 (`LICENSE.md`, copied unchanged). Trademarks: see `DISCLAIMER.md`, copied unchanged. The
  marks belong to their owners and are used only to identify each package.
- One change per file: the brand colour from simple-icons' `data/simple-icons.json` is written as the `fill` of
  the `<svg>` element. Each file was checked to be one `<title>` and one `<path>` in a 24 x 24 viewBox, with no
  script, handler, `foreignObject` or external reference (`test/renderer/packages/packageLogos.test.js` holds it).
- Why vendored, not a dependency: 44 small files (about 65 KB) against a package of thousands of icons
  (AGENTS.md section 17).
- Why here and not in src/: the source tree holds code only, and the renderer imports only from src/ and shared/.
  So the files live here as the record of what was copied, and `src/features/packages/packageLogoPaths.ts` holds
  each file's path data byte for byte (the test checks it). The screen draws a mark as an `<img>` whose address is a
  data URL made from that path and the brand colour: never injected as markup, never fetched.
- To add one: copy `icons/<slug>.svg` from the same release, add its brand colour as `fill`, copy its path into
  `packageLogoPaths.ts`, and add the slug and the package names to `src/features/packages/packageLogoTable.ts`.
  Only marks simple-icons has; never draw one.
