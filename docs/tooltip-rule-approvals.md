# Tooltip rule: changes that need the owner's approval

The custom-tooltip sweep (`fix/custom-tooltips-everywhere`) replaced every native `title` in `src/` and `studio/src/`
with `data-tooltip`, which `src/ui/GlobalTooltip.tsx` draws as the app's own tip. The test
`test/renderer/ui/nativeTitleCollision.test.ts` already holds the ban. The pieces below touch files that change only
with a human's approval (AGENTS.md "Enforcement"), so they are written out here instead of applied.

## 1. AGENTS.md

Insert after the "Dropdowns" section, before "Scroll containers":

```diff
 row the same everywhere. `stacki/no-native-select` rejects `<select>` and `createElement('select')`.
 
+## Tooltips
+
+Hover text is always the app's own tip: put `data-tooltip="…"` on the element (drawn by
+`GlobalTooltip`, `src/ui/GlobalTooltip.tsx`), never `title`, in Desktop, Studio and the demo alike;
+an icon-only control also keeps an `aria-label`. Why: the browser's tooltip is drawn by the operating
+system, cannot be styled or themed, waits its own long delay and covers the app's own tips.
+`stacki/no-native-title` and `test/renderer/ui/nativeTitleCollision.test.ts` reject a `title`
+(an iframe's `title`, its accessible name, is the one exception).
+
 ## Scroll containers
```

## 2. New file `scripts/eslintPlugin/noNativeTitle.mts`

```ts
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

import type { TSESLint, TSESTree } from '@typescript-eslint/utils';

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
```

The one `.title =` that stays, `src/features/palette/snapshotProducer.ts` (`frame.title`, the hidden preview iframe's
accessible name), takes an `eslint-disable-next-line stacki/no-native-title -- names an iframe, never shown on hover`.

## 3. `scripts/eslintPlugin/index.mts`

```diff
 import { noNativeSelect } from './noNativeSelect.mts';
+import { noNativeTitle } from './noNativeTitle.mts';
 import { noNull } from './noNull.mts';
@@
   'no-native-select': noNativeSelect,
+  'no-native-title': noNativeTitle,
   'no-null': noNull,
```

## 4. `eslint.config.mjs`

```diff
   {
     // AGENTS.md "Dropdowns": the renderer chooses from lists with src/ui/Dropdown.tsx,
     // never a native <select>. Studio's config (studio/eslint.config.ts) holds
     // studio/src and the demo to the same rule.
+    // AGENTS.md "Tooltips": hover text is data-tooltip (src/ui/GlobalTooltip.tsx), never a native title.
     files: ['src/**/*.{ts,tsx}'],
-    rules: { 'stacki/source-layers': ['error', SOURCE_LAYERS], 'stacki/no-native-select': 'error' },
+    rules: { 'stacki/source-layers': ['error', SOURCE_LAYERS], 'stacki/no-native-select': 'error', 'stacki/no-native-title': 'error' },
   },
```

## 5. `studio/eslint.config.ts`

```diff
 import { noNativeSelect } from './vendor/stacki/scripts/eslintPlugin/noNativeSelect.mts';
+import { noNativeTitle } from './vendor/stacki/scripts/eslintPlugin/noNativeTitle.mts';
@@
     // The editor and the stacki.build demo choose from lists with the custom
-    // dropdown (vendor/stacki/src/ui/Dropdown.tsx), never a native <select>.
+    // dropdown (vendor/stacki/src/ui/Dropdown.tsx), never a native <select>, and show
+    // hover text with data-tooltip (vendor/stacki/src/ui/GlobalTooltip.tsx), never a native title.
     files: ['src/**/*.{ts,tsx}', 'demo/**/*.{ts,tsx}'],
-    plugins: { stacki: { rules: { 'no-native-select': noNativeSelect } } },
-    rules: { 'stacki/no-native-select': 'error' },
+    plugins: { stacki: { rules: { 'no-native-select': noNativeSelect, 'no-native-title': noNativeTitle } } },
+    rules: { 'stacki/no-native-select': 'error', 'stacki/no-native-title': 'error' },
   },
```

## 6. `studio/scripts/shared-source.json` (applied with the rule, so the vendored copy exists)

```diff
     "scripts/eslintPlugin/noNativeSelect.mts",
+    "scripts/eslintPlugin/noNativeTitle.mts",
```

## 7. `docs/enforcement.md` row (after "Dropdowns")

```diff
+| — | Tooltips: hover text is `data-tooltip` (GlobalTooltip), never a native `title` | lint: `stacki/no-native-title` in `src/` via `eslint.config.mjs`, and in `studio/src/` and `studio/demo/` via `studio/eslint.config.ts`; test: `test/renderer/ui/nativeTitleCollision.test.ts` (scanner `test/helpers/nativeTitleScan.ts`), `test/renderer/ui/globalTooltip.test.js` for the tip's behaviour |
```
