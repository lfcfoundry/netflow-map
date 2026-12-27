# Claude handoff: bound Netflow file intake memory

**Requested by the owner.** Please reproduce this source-based resource risk, prepare a focused fix on a Claude branch, and add regression coverage. This handoff contains no product-code changes.

## Review basis

- Repository: `lfcfoundry/netflow-map`.
- Source baseline: `origin/main` at `c8fa1cd14b04fe23a9a109e48ad5a593bb0e39fb` (fetched 2026-12-27).
- Static review only. No runtime reproduction, tests, or benchmark were run.
- Inputs are files selected or dropped by the user; this finding concerns local availability and memory use.

## P2 — Per-file and file-count limits do not bound aggregate intake

The data tab limits an ordinary file to 60,000,000 bytes and limits a selection/drop walk to 5,000 files (`src/app/10-data.js:6,28,41,68`). Those limits still allow a large aggregate workload. `filesFromInput` maps every selected file to `readFile` in one `Promise.all` (`src/app/10-data.js:66-70`). A dropped directory does the same across each entry batch (`src/app/10-data.js:37-50`), and the resolved text objects are retained in `acc.files` until the walk finishes (`src/app/10-data.js:43,61`). A selection with many individually valid files can therefore start many whole-file reads at once and retain all decoded contents together.

The current limits are useful per-file safeguards, but do not cap total bytes in flight or retained across a selection. This is a static code-path finding; no browser memory failure was reproduced.

### Reproduction and fix direction

Use controlled `File`-like inputs with sizes near the per-file limit and instrument active `text()` calls and retained results. Cover both file-input selections and recursive directory drops. Avoid allocating multi-gigabyte fixtures merely to demonstrate the concurrency pattern.

Add bounded read concurrency and a cumulative input budget checked from file sizes before starting reads. Account for archive expansion separately so compressed size cannot evade the aggregate budget. Preserve deterministic input order and existing skip/report behavior. If cancellation is introduced, ensure pending reads stop or are safely ignored after cancellation.

### Validation expectations

- Regression coverage proves the active read count stays within the chosen limit and the aggregate budget stops additional reads before their contents are materialized.
- Existing supported text, archive, and map-file flows retain their ordering and accurate skip messages.
- Report exact focused test/browser commands and any remaining limits. Do not claim a measured speedup without before/after measurements.
