// AGENTS.md "Tooltips": hover text is the app's own tip, `data-tooltip` drawn by
// src/ui/GlobalTooltip.tsx, never the browser's native `title`. The native box is
// drawn by the operating system, cannot be styled or themed, and covers the app's
// own tips. Rejected spellings: a `title` attribute on a JSX DOM element (an
// iframe's `title` is its accessible name and is allowed), a JSX `<title>`
// element (an SVG's hover text), `element.title = …` (except `document.title`)
// and `setAttribute('title', …)`. A component's `title` prop is a heading and is
// not reported; a component that forwards DOM attributes omits `title` from its
// props type, so the compiler rejects it there.
//
// This file imports types only, so Studio's ESLint config can load the vendored
// copy (studio/scripts/shared-source.json) without the rest of the plugin.

import type { TSESLint } from '@typescript-eslint/utils';

const MESSAGE =
  'Use data-tooltip (the app tip, src/ui/GlobalTooltip.tsx), never a native title: it cannot be styled or themed and ' +
  'covers the app’s own tips; keep an aria-label on an icon-only control (AGENTS.md "Tooltips").';

// DOM elements whose `title` is an accessible name the browser does not show on hover.
const TITLE_TAGS_ALLOWED: ReadonlySet<string> = new Set(['iframe']);

export const noNativeTitle: TSESLint.RuleModule<'nativeTitle'> = {
  meta: {
    type: 'problem',
    docs: { description: 'Hover text is the app tip (data-tooltip), never a native title (AGENTS.md "Tooltips").' },
    messages: { nativeTitle: MESSAGE },
    schema: [],
  },
  defaultOptions: [],
  create(context) {
    return {
      JSXOpeningElement(node) {
        if (node.name.type !== 'JSXIdentifier') {
          return;
        }
        const tag = node.name.name;
        if (!isIntrinsic(tag)) {
          return;
        }
        if (tag === 'title') {
          context.report({ node, messageId: 'nativeTitle' });
          return;
        }
        if (TITLE_TAGS_ALLOWED.has(tag)) {
          return;
        }
        for (const attribute of node.attributes) {
          if (attribute.type === 'JSXAttribute') {
            if (attribute.name.type === 'JSXIdentifier' && attribute.name.name === 'title') {
              context.report({ node: attribute, messageId: 'nativeTitle' });
            }
          }
        }
      },
      AssignmentExpression(node) {
        const target = node.left;
        if (target.type !== 'MemberExpression') {
          return;
        }
        if (target.property.type !== 'Identifier' || target.property.name !== 'title' || target.computed) {
          return;
        }
        if (target.object.type === 'Identifier' && target.object.name === 'document') {
          return;
        }
        // `someWindow.document.title` names a window's document too, never hover text.
        if (target.object.type === 'MemberExpression' && target.object.property.type === 'Identifier' && target.object.property.name === 'document') {
          return;
        }
        context.report({ node, messageId: 'nativeTitle' });
      },
      CallExpression(node) {
        const callee = node.callee;
        if (callee.type !== 'MemberExpression' || callee.property.type !== 'Identifier' || callee.property.name !== 'setAttribute') {
          return;
        }
        const first = node.arguments[0];
        if (first !== undefined && first.type === 'Literal' && first.value === 'title') {
          context.report({ node, messageId: 'nativeTitle' });
        }
      },
    };
  },
};

// A lower-case JSX name is a DOM element; a capitalised one is a component.
function isIntrinsic(tag: string): boolean {
  const first = tag.charAt(0);
  return first.length > 0 && first === first.toLowerCase();
}
