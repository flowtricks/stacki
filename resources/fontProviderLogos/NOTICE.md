# Font provider marks

The marks the Fonts screen's provider lists draw for Google Fonts (and Google Icons), Fontsource and Fontshare, taken
from each provider's own site on 2026-12-03 with the owner's approval, and used only to identify the provider beside
its name (`src/features/fonts/fontProviderMarks.tsx` draws them; `test/renderer/fonts/fontProviderLogos.test.js`
holds the drawing to these files). The marks belong to their owners. Bunny Fonts' mark is simple-icons'
(`resources/brandLogos/`).

| File | Source | Terms | Changed |
|---|---|---|---|
| `googlefonts.svg` | The favicon fonts.google.com links: `https://www.gstatic.com/images/icons/material/apps/fonts/1x/catalog/v5/favicon.svg` | Google's trademark; Google's brand terms (about.google/brand-resource-center) ask for approval to use its logos. Used here only to name the provider, as the earlier simple-icons mark was; the owner approved it. | The invisible 16 x 16 background path is left out; colours and shapes unchanged. |
| `fontsource.svg` | The logo in fontsource.org's header (`<title>Fontsource Logo</title>`), its square mark only | Fontsource's mark; the project is MIT-licensed open source and states no separate logo terms. | The wordmark beside the square is left out; the square's box is the view box. |
| `fontshare.svg` | The "F" of the logo in fontshare.com's header (`fontshareLogo` in its script), which is the site's own favicon | Fontshare (Indian Type Foundry) states no logo terms on its site. | Only the "F" path, in `currentColor` so it reads on either theme, in a square view box around it. |

Not used: Adobe Fonts' logo. Adobe's trademark guidelines (`https://www.adobe.com/legal/permissions/trademarks.html`)
say Adobe logos and product icons may not be included in a third party's software without a prior written licence;
names may identify Adobe products, logos may not. Adobe Fonts keeps Central's font icon.

Each file is a plain SVG with no script, handler, style, `foreignObject` or external reference. Under 1 KB together.
