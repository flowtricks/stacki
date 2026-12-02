// The canvas page's copy of what its page gives a component (shared/properties/canvasPageContext.ts): the markup that
// puts the page's inline styles, stylesheets, SVG definitions, wrapper properties and module scripts on the canvas page.
// The context itself is written into the page's frontmatter as data (`pageContext`, canvasPage.ts); everything here
// reads it through expressions, so nothing from the page is ever written into the canvas page as markup or code.
import { assert } from '../../../../shared/core/assert';
import { canvasVariableName, canvasVariableValue } from '../../../../shared/properties/canvasPageAssets';
import { CHROME_LAYER } from './canvasChrome';

/** The attribute a stylesheet copied from the page carries: the dev server's id of its module, when it is one. */
export const CONTEXT_SHEET_ATTRIBUTE = 'data-stacki-context-sheet';

/**
 * In the <head>, after the chrome and before the dev server's own stylesheets, as on the page: its inline styles, then
 * each stylesheet it loads, in its order, then what the wrappers around its first instance give the component.
 */
export const CONTEXT_HEAD = `{pageContext.inlineStyles.map((css) => <style is:inline data-stacki-context set:html={css}></style>)}
{pageContext.sheets.map((sheet) => <link rel="stylesheet" href={sheet.href} ${CONTEXT_SHEET_ATTRIBUTE}={sheet.source ?? ''} />)}
{contextVariables !== '' && <style is:inline data-stacki-context set:html={contextVariables}></style>}`;

/**
 * First in the <body>: the page's SVG definitions, where a `url(#id)` finds them, drawn nowhere; then the script that
 * leaves the canvas page's own live copy of a stylesheet the page also loads as the one that applies.
 */
export const CONTEXT_BODY_START = `{pageContext.definitions.length > 0 && <svg aria-hidden="true" width="0" height="0" style="position: absolute; overflow: hidden" data-stacki-context set:html={pageContext.definitions.join('')}></svg>}
<script is:inline set:html={${JSON.stringify(duplicateSheetScript())}}></script>`;

/** Last in the <body>, after the canvas's own script: the project's module scripts its page runs. */
export const CONTEXT_BODY_END = `{pageContext.scripts.map((src) => <script is:inline type="module" src={src}></script>)}`;

/**
 * The rule that gives every frame what the wrappers around the component's instance give it on its page; `` when
 * they give it nothing. The parser admitted only plain names and one-declaration values (canvasPageAssets.ts).
 *
 * `rootClasses` are the classes the person put on the canvas root (componentCanvas.ts CanvasRoot.classes). With none,
 * the values go on each frame, the instance's parent, so the instance inherits them as from its wrapper on the page. A
 * class on the root is the person choosing the frames' context (a theme class, theme-dark): values written on a frame
 * would hide it, since a value set on an element beats one inherited from the root, so a wrapper's light theme would
 * keep every frame light under a dark root. They then become the root's defaults instead, in the canvas's own layer,
 * the weakest: whatever the site's rules give the root under its classes wins, and only what they leave unset stays.
 * Custom properties go on <html>, where theme classes set theme variables; the text properties on <body>, where the
 * site's own body rule decides them from those variables, and where a font size leaves `rem` unchanged.
 */
export function contextVariablesCss(variables: Readonly<Record<string, string>>, rootClasses: readonly string[]): string {
  const entries = Object.entries(variables);
  for (const [name, value] of entries) {
    assert(canvasVariableName(name), 'A carried property has a plain name');
    assert(canvasVariableValue(value), 'A carried value is one declaration');
  }
  if (entries.length === 0) {
    return '';
  }
  const declared = (kind: 'all' | 'custom' | 'text'): string =>
    entries
      .filter(([name]) => kind === 'all' || name.startsWith('--') === (kind === 'custom'))
      .map(([name, value]) => `${name}: ${value};`)
      .join(' ');
  const css = rootClasses.length === 0 ? `stacki-frame[data-frame] { ${declared('all')} }` : rootDefaults(declared);
  assert(!css.includes('</'), 'The carried properties never close their element');
  assert(css.includes('stacki-frame') === (rootClasses.length === 0), 'The values sit on the frames only while the root has no classes');
  return css;
}

// The carried values as the canvas root's defaults, in the canvas's own (weakest) layer; an empty group is left out.
function rootDefaults(declared: (kind: 'custom' | 'text') => string): string {
  const rules = [
    { selector: 'html', declarations: declared('custom') },
    { selector: 'html > body', declarations: declared('text') },
  ].filter((rule) => rule.declarations !== '');
  assert(rules.length > 0, 'A carried value lands on the root or its body');
  return `@layer ${CHROME_LAYER} { ${rules.map((rule) => `${rule.selector} { ${rule.declarations} }`).join(' ')} }`;
}

// A stylesheet the canvas page loads itself (the component's, the project's src/styles) is the live one: the dev server
// updates it as its file changes. Where the page's copy is the same module, the copy is switched off, so a rule deleted
// from the file does not stay behind in it. Switched off through the stylesheet object, never by moving or changing an
// element: the editor's in-place update of a rewritten canvas page (electron/previewClient/morphPatch.ts) expects the
// page's elements where the server put them. A link that has not loaded when this runs is switched off as it loads.
export function duplicateSheetScript(): string {
  const script = `(function () {
  var own = new Set();
  document.querySelectorAll('style[data-vite-dev-id]').forEach(function (style) { own.add(style.getAttribute('data-vite-dev-id')); });
  document.querySelectorAll('link[${CONTEXT_SHEET_ATTRIBUTE}]').forEach(function (link) {
    if (!own.has(link.getAttribute('${CONTEXT_SHEET_ATTRIBUTE}'))) return;
    var off = function () { if (link.sheet) link.sheet.disabled = true; };
    off();
    link.addEventListener('load', off);
  });
})();`;
  assert(!script.includes('</'), 'The duplicate sheet script never closes its element');
  return script;
}
