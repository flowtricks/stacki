// Astro's own types are not installed in the fixture: an .astro module is a component value.
declare module '*.astro' {
  const component: (props: Readonly<Record<string, unknown>>) => unknown;
  export default component;
}
