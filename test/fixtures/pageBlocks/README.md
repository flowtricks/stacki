Fixture for a page built from CMS sections (test/electron/parse/dynamicComponents.test.js and the
suites beside it): `src/pages/index.astro` loops over `home.sections` from `src/content/home.json`
and renders `blocks[_type]` for each, where `src/components/blocks/index.ts` maps each `_type` to an
imported component. The fourth section names a `_type` the map does not have, so it stays unresolved.
