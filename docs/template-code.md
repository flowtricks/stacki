# Code in the template

In an Astro template `{ … }` holds an expression, so statements live only in a function body the template calls. The
Navigator shows that code without ever writing it: a loop's callback gets a **Code** row before its markup (a loop
node), and a function called where it stands becomes a **Code block** (a `function` node) whose first row is its Code
row and whose other rows are the markup it returns. That markup is the page's own: it selects on the canvas, takes
props, words, Wrap, and Delete or Duplicate inside it, and every edit is a byte edit of that markup alone.

| Reader | File |
|---|---|
| Which functions and which returned pieces are modelled (TypeScript) | `electron/parse/astroFunctionSyntax.ts` |
| The node, its parts and children | `electron/parse/astroTemplate.ts` (`tryParseFunction`) |
| The Code row's code and names (Lezer) | `shared/page/templateCode.ts` |
| Gestures that would change how many pieces the code returns | `src/editor/codeRoots.ts`, `shared/engine/planTree.ts` |

## Modelled as a Code block

- `{(() => { … return <p/>; })()}`, `async`, `(function () { … })()`, with typed or destructured parameters.
- The first argument of `.then(…)`: `{await load().then((data) => { … return <p/>; })}`.
- The same after `cond &&` or in a ternary branch (the condition stays a condition node around it).
- Several returns (`if (!x) return <p/>; … return <div/>;`): each returned root is a row.
- A returned expression the template parser models: a ternary (a condition node), a loop (a loop node), another
  such function (nested Code blocks), and `<>…</>` roots.
- Template literals and any TypeScript syntax in the code: TypeScript reads it; the parts are kept as written.

The data picker's **Code** group offers, inside a Code block, the function's parameters and everything its body
declares at its top level, with kind and written type.

## Still one Code row

Each of these keeps the whole expression one opaque **Code · names** row with its tooltip, written back as it was:

| Shape | Why |
|---|---|
| Markup in a declaration (`const el = <p/>; return <div>{el}</div>;`) | It renders where `{el}` is read, not where it is written. |
| Markup pushed in a loop or built in a callback (`items.map(…)` inside a declaration, `.some(…)`) | It renders some other number of times than once. |
| A callback that is not called where it stands (`run(() => <p/>)`) | Nothing says when, or whether, it runs. |
| A generator (`function* () { yield <p/>; }`) | `yield` is not a return. |
| A returned expression the parser does not model (`return x ?? <p/>`, `[<a/>, <b/>]`) | No node can say it. |
| Code TypeScript reports an error in, outside the markup | The page cannot build either. |

Taking a returned root away, or standing a new one beside it (Delete, Cut, Duplicate, Paste, a drop or move), is refused
with a toast: the code has one place for each piece. Edit the code in the Code panel to change that.

## Bounds

`TEMPLATE_CODE_LIMITS` (`shared/page/templateCodeTypes.ts`): 64k characters of source, 20,000 syntax nodes visited, 256
statements, 64 names, 256 cached reads, and **64 pieces of markup per function** (`markupRootsMax`); past any of them
the expression stays one Code row. Nothing here runs the person's code.
