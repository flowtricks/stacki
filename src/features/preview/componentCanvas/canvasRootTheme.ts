// Which theme the component canvas draws its frames in. The canvas root (the canvas page's <html>) takes attributes from
// the layout's literal ones (`htmlAttributes`), the page the canvas was opened from (`pageContext.html`,
// docs/component-canvas-context.md) and the classes the person gives the root in the Settings panel
// (componentCanvas.ts CanvasRoot.classes).
//
// The page once wrote them as `<html {...htmlAttributes} {...pageContext.html} class={...}>`. Each spread writes its own
// `class` attribute, so a page whose <html> had a class (a layout's `theme-dark`) was served with two or three of them,
// and an HTML parser keeps only the first: the person's theme-light, and the canvas's own class, never reached the
// root, and a layout literal beat the live page. Now every source is merged into one object first and the root is
// written with one `class`.
//
// The person's classes replace the page's rather than join them: a page drawn in theme-dark and a root given theme-light
// would otherwise carry both, and whichever theme rule the site states last wins whatever the person chose. The root
// carries exactly what the class field shows; with none, the page's own class stands, as on the page. A theme the page
// states as an attribute (`data-theme` and its common spellings) is taken off with it, since a theme class and a theme
// attribute on one root are two themes again. The <body> keeps the page's classes, except one of the same family as a
// class the person chose (`theme-light` beside a chosen `theme-dark`, or `light` beside `dark`), and is given the
// person's classes as well, so `body.theme-dark` rules match as `html.theme-dark`, `:root.theme-dark` and `.theme-dark`
// rules do.
//
// The page is rendered by the project's dev server, which cannot import the editor's code, so the merge is written into
// the page's frontmatter as plain JavaScript (as canvasChrome.ts writes the page's script). Its test runs this text.
import { assert } from '../../../../shared/core/assert';
import { CANVAS_LIMITS } from '../../../../shared/properties/componentCanvas';

/** Attributes a project themes a page with, the way a class does; a chosen class takes them off the canvas root. */
export const ROOT_THEME_ATTRIBUTES = ['data-theme', 'data-color-scheme', 'data-color-mode', 'data-mode', 'data-bs-theme'] as const;

/** The class the canvas's own styles and the editor know the canvas root by; always last on it. */
export const CANVAS_ROOT_CLASS = 'stacki-designer';

/** The names the frontmatter defines for the page's <html> and <body> to spread, each holding `class` at most once. */
export const ROOT_BINDINGS = { html: 'canvasRootHtml', body: 'canvasRootBody' } as const;

/**
 * Frontmatter that defines `canvasRootHtml` and `canvasRootBody` from `htmlAttributes`, `bodyAttributes` (the layout's
 * literal ones) and `pageContext` (the live page's, later so they win), with `rootClasses` (the person's) over both.
 */
export function canvasRootFrontmatter(rootClasses: readonly string[]): string {
  assert(rootClasses.length <= CANVAS_LIMITS.rootClassesMax, 'The canvas root carries a bounded number of classes');
  for (const name of rootClasses) {
    assert(/^-?[A-Za-z_][\w-]*$/.test(name), 'A root class is a plain class name');
  }
  const source = `const canvasRootChosen = ${JSON.stringify(rootClasses)};
const canvasRootThemes = ${JSON.stringify(ROOT_THEME_ATTRIBUTES)};
const canvasRootWords = (value) => String(value ?? '').split(/\\s+/).filter((name) => name !== '');
const canvasRootFamily = (left, right) => {
  if (left === right) return true;
  if (left === 'light' || left === 'dark') return right === 'light' || right === 'dark';
  const leftCut = left.lastIndexOf('-'), rightCut = right.lastIndexOf('-');
  return leftCut > 0 && rightCut > 0 && left.slice(0, leftCut) === right.slice(0, rightCut);
};
const canvasRootKept = (attributes) => Object.fromEntries(Object.entries(attributes).filter(([name]) => name !== 'class' && (canvasRootChosen.length === 0 || !canvasRootThemes.includes(name))));
const canvasRootPage = { ...htmlAttributes, ...pageContext.html };
const canvasBodyPage = { ...bodyAttributes, ...pageContext.body };
const ${ROOT_BINDINGS.html} = { ...canvasRootKept(canvasRootPage), class: [...new Set([...(canvasRootChosen.length === 0 ? canvasRootWords(canvasRootPage.class) : canvasRootChosen), ${JSON.stringify(CANVAS_ROOT_CLASS)}])].join(' ') };
const canvasBodyClasses = [...new Set([...canvasRootWords(canvasBodyPage.class).filter((name) => !canvasRootChosen.some((chosen) => canvasRootFamily(name, chosen))), ...canvasRootChosen])];
const ${ROOT_BINDINGS.body} = { ...canvasRootKept(canvasBodyPage), ...(canvasBodyClasses.length === 0 ? {} : { class: canvasBodyClasses.join(' ') }) };`;
  assert(!source.includes('---'), 'The root frontmatter never ends the frontmatter');
  assert(!source.includes('</'), 'The root frontmatter never closes an element');
  return source;
}
