# Issue #127: changes that need the owner's approval

The fix for issue #127 (a large page crashed the component preview through a fixed node bound) is in
`electron/previewServer/componentPreviewRecipe.ts`. The rule below generalises it. It touches files that
change only with a human's approval (AGENTS.md, CLAUDE.md, `scripts/eslintPlugin/`), and the request to
make it reached this branch through a coordinating agent, not from the owner directly. An agent's message
is not the owner's approval, so these edits are written here, exactly, for the owner to apply or confirm.

## AGENTS.md: Non-negotiable 11

Append after item 10 of "Non-negotiables":

```markdown
11. **No limit on user content — this rule overrides every other rule here, including §10.** Stacki works with any size page, project, file, collection, tree or stylesheet a user has. Code never rejects, truncates, refuses to render, or asserts on user content because it exceeds a fixed count or size. Loops over user content are still bounded (§10), but the bound is derived from the input itself (a walk visits at most the nodes it was given), never a fixed constant. Fixed limits are allowed only where the outside world imposes them: platform maximums, data from third-party services, and untrusted input from outside the user's project. Where a huge input would be slow, make it fast (batch, virtualize, work incrementally); never cap it.
```

## AGENTS.md: §10

Add as the first line under `### 10. Bounds — put a limit on everything`:

```markdown
Bounds on user content follow Non-negotiable 11: derived from the input, never a fixed cap.
```

Replace the second bullet of §10:

```diff
-- **Queues, retries, batches, pages, and caches are capped** — the constants
-  live in `LIMITS` (§5), enforcement lives at the boundary or the point of
-  accumulation. Hit the limit → backpressure or fail fast, never silent growth.
+- **Queues, retries, batches, caches, and data from outside the user's project
+  are capped** — the constants live in `LIMITS` (§5), enforcement lives at the
+  boundary or the point of accumulation. Hit the limit → backpressure or fail
+  fast, never silent growth. User content (pages, trees, files, entries, rules)
+  is never capped by a constant; its loops are bounded by the input's own size.
```

## AGENTS.md: Forbidden patterns table

Add a row:

```markdown
| fixed count/size cap on user content (page nodes, files, entries, CSS rules) | a bound derived from the input; make large inputs fast, never reject them |
```

## CLAUDE.md

Add after the `@AGENTS.md` line:

```markdown
## Non-negotiable

Stacki works with any size page or project: never cap user content (AGENTS.md rule 11).
```

## docs/enforcement.md and a guard

Once rule 11 is in AGENTS.md, map it in `docs/enforcement.md` to a new ESLint rule in
`scripts/eslintPlugin/`, `stacki/no-fixed-user-content-cap`: it reports an `assert(...)` or an early
`return` whose condition compares an index, count or `.length` against a numeric literal or a `*Max`
member of a limits object, inside the user-content folders (`shared/page`, `shared/properties`,
`electron/parse`, `electron/properties`, `electron/previewServer`, `src/`), with an allowlist file
(`test/helpers/userContentCapAllowlist.json`, one entry per outside-world limit with its reason), on the
pattern of `test/helpers/scrollGutterAllowlist.json`.

## Already in this branch

- Component preview (`electron/previewServer/componentPreviewRecipe.ts`): a page instance is read, converted and
  walked with bounds taken from its markup (no 256-node, 12-level or 32-child cap); the conversion iterates.
- Files editor (`shared/ipc/fileExplorer.ts`, `electron/git/gitCommittedText.ts`): `textBytesMax` was 8 MiB; it is
  now the platform's string ceiling, and the committed blob is read with room sized by ls-tree, not git's fixed
  64 MiB output buffer.

## Sweep: why the rest is not in this branch

A scan finds about 1,600 `*Max: <number>` constants in `shared/`, `electron/` and `src/`, among them
user-content caps such as `DEFAULT_LIMITS` (insertion recipes: 256 nodes, 32 children, 12 levels, 256 KiB
`.stacki/components.json`), `RICH_DOM_LIMITS` (20,000 rich-text nodes), `PROPERTY_LIMITS.nodesMax`
(200,000, asserted in `electron/properties/*` and `electron/parse/astroSyntax.ts`), `LIMITS.treeDepthMax`
(64, in the protected `shared/core/limits.ts`) and `PASTE_LIMITS`. Each needs its own change and tests:
the recipe resolver's node budget, for one, is what stops a recipe that nests recipes from expanding
exponentially, so lifting it needs memoised expansion, not a bigger number. Converting them belongs in
scoped follow-ups once rule 11 is adopted, with the guard above listing what remains.

## Done on fix/rule-11-caps (release 1.4.25, owner-approved)

The owner approved rule 11 and the guard directly. The caps named above are converted on that branch (rich text,
property walks, tree depth, paste, Files panel listings, the astro.config and Redirects reader, insertion recipes),
and `stacki/no-fixed-user-content-cap` runs with `test/helpers/userContentCapAllowlist.json`: its `outside-world`
entries are the limits that stay, with their reasons, and its `pending` entries are the caps still to convert. Each
pending entry leaves the list in the change that converts it.
