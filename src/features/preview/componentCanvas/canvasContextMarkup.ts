// The canvas page's copy of what its page gives a component (shared/properties/canvasPageContext.ts): the markup that
// puts the page's inline styles, stylesheets, SVG definitions, wrapper properties and module scripts on the canvas page.
// The context itself is written into the page's frontmatter as data (`pageContext`, canvasPage.ts); everything here
// reads it through expressions, so nothing from the page is ever written into the canvas page as markup or code.
import { assert } from '../../../../shared/core/assert';
import { canvasVariableName, canvasVariableValue } from '../../../../shared/properties/canvasPageAssets';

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
 * The rule that gives every frame what the wrappers around the component's first instance give it on its page; `` when
 * they give it nothing. The parser admitted only plain names and one-declaration values (canvasPageAssets.ts).
 */
export function contextVariablesCss(variables: Readonly<Record<string, string>>): string {
  const declarations = Object.entries(variables).map(([name, value]) => {
    assert(canvasVariableName(name), 'A carried property has a plain name');
    assert(canvasVariableValue(value), 'A carried value is one declaration');
    return `${name}: ${value};`;
  });
  if (declarations.length === 0) {
    return '';
  }
  // On the frame, the instance's parent: the instance inherits them as from its wrapper on the page.
  const css = `stacki-frame[data-frame] { ${declarations.join(' ')} }`;
  assert(!css.includes('</'), 'The carried properties never close their element');
  return css;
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
