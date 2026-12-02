# Recovered gate-report artifacts

The source of the gate report, `scripts/gate/gateReport.ts`, was written, built and lost before it was
committed (corrections ledger C-04). These three files are the only surviving copy, recovered from
`/tmp/stacki-gate-report-recovery/` on 2026-12-02:

| File | What it is |
|---|---|
| `gateReport.js` | The compiled report: schema, bounds, writer, and parser. |
| `gateReport.d.ts` | The compiled types, including `GATE_REPORT_LIMITS`. |
| `runTests.js` | The compiled gate entry point, wiring `--report=<path>` into the run. |

They are reference material, not part of any build: `scripts/tsconfig.build.json` emits `.ts` only, so
nothing here is compiled, imported, or run. Prettier has reformatted the two `.js` files; their
semantics are unchanged, and the originals are still in `/tmp`.

Delete this folder when the C1 change lands `scripts/gate/gateReport.ts` with its parse test and
re-wires `--report`. This folder exists so that loss cannot happen again in the same way: a compiled
artifact that no commit contains is not a source.
