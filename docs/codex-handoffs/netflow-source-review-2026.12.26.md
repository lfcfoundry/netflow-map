Copyright (c) 2026 LFC Foundry. MIT License.

# CODEX findings: Netflow Map source review (2026-12-26)

## Review target and limits

- Repository: `lfcfoundry/netflow-map`.
- Reviewed branch and exact source: `codex/netflow-import-csv-20261223` at `6821e37` (`Harden import limits and CSV exports`).
- This was a read-only static review. No tests were run and no source files were changed as part of the review.
- The findings below need focused reproduction and regression tests before fixes. Imported files are user-selected local inputs; the availability concerns still matter for files a user may be asked to open.

## Findings

### P2 — Prototype-named node IDs break Network layout

`NFMImport.Builder` accepts IDs including `__proto__`, `constructor`, and `toString`; the import regression tests explicitly preserve these IDs (`test/import-fixes.test.js:15`). `networkLayout` builds `idxOf` as `{}` and assigns `idxOf[nd.id] = k` (`src/engine.js:1898`). For `__proto__`, the inherited setter intercepts that assignment, so the numeric index is not stored. Network layout then uses the inherited prototype as an adjacency-array index (`src/engine.js:1902`) and can throw, even for an isolated node when it computes its size (`src/engine.js:1919`). The same layout builds ordinary objects keyed by IDs for positions (`src/engine.js:1931` and near the function return); the engine also builds `cls` and `laneOfBox` as ordinary objects (`src/engine.js:2562`). Group and lane selection reads `cls` by node ID (`src/app/32-interact.js:9`), so `__proto__` is also mishandled there. Keep `constructor` and `toString` in the regression matrix to ensure all supported special IDs remain safe.

**Reproduce:** import two nodes, one with ID `__proto__`, connect them, and open the Network view. Also check a lone `__proto__` node and group/lane selection. Exercise `constructor` and `toString` as boundary cases. Do not “fix” this by rejecting IDs already supported by the importer.

**Direction:** use `Map` or `Object.create(null)` consistently for maps keyed by imported IDs; add engine and interaction regression coverage for the supported special IDs.

### P2 — A map file can restore invalid cached coordinates

`layoutXY` converts saved arrays or base64 bytes into a `Float64Array` without validating coordinate count or finiteness (`src/app/75-mapfile.js:189`). `openMapBytes` stores those coordinates under the file-provided layout key (`src/app/75-mapfile.js:234`). The storage limit checks byte size, but not the coordinate values (`src/layoutstore.js:61`). Network layout later accepts a saved result when its key matches and the vector has `2 * nodeCount` entries, then applies coordinates and dimensions directly (`src/engine.js:1926`).

A modified copy of a legitimate map file can retain its graph and layout key while replacing coordinates with non-finite or extreme values. The matching layout is then persisted and reused for that graph, potentially leaving its map unusable until the cached entry is removed.

**Reproduce:** take a valid map file with a saved Network layout, preserve its graph and layout key, and alter its saved coordinates to include `NaN`, infinity, or extreme values. Reopen it and check whether the invalid layout is stored or used. Also try mismatched coordinate counts and invalid width/height.

**Direction:** validate layout vectors against the sanitized graph and require finite, bounded coordinates and dimensions before storage and before restore. Invalid saved geometry should be discarded and recomputed.

### P2 — `.lfc` input bypasses the file-size guard and is fully unpacked

`readFile` queues `.lfc` files before the `MAX_ONE` check (`src/app/10-data.js:25`). `openMapFile` reads the entire file into bytes (`src/app/75-mapfile.js:253`), and `openMapBytes` calls `LfcPack.unpackTables` before checking the decoded document or sanitizing node/edge counts (`src/app/75-mapfile.js:230`). The table unpacker walks blocks and accumulates decoded rows (`vendor/lfc-pack.js:2230` and `vendor/lfc-pack.js:2260`). Thus the graph limits do not bound the memory used to read and unpack a hostile or simply oversized map file.

**Reproduce:** try an oversized `.lfc` and a valid-format file with a high compressed-to-decoded size ratio. Confirm rejection happens before full byte loading or table materialization, and that the app remains responsive.

**Direction:** apply an input-byte cap to `.lfc` files and enforce decoded-byte/table/row budgets inside the unpack path before accumulating all data. Keep limits aligned with the largest map files the app actually supports.

### P2 — Nodes-table links are retained past the edge limit

In nodes-mode table import, every parsed link is copied into `pending` before `Builder.edge` applies `MAX_EDGES` (`src/importers.js:411` and `src/importers.js:419`). `splitLinks` also materializes the tokens first (`src/importers.js:610`). A text file may be up to 60 MB (`src/app/10-data.js:6`), while the graph edge cap is 800,000 (`src/importers.js:10`); duplicate targets still occupy the temporary list even when the final graph deduplicates them. This creates avoidable peak-memory growth on large or adversarial tables.

**Reproduce:** import a nodes table with a single large links cell containing substantially more than 800,000 entries, including repeated targets. Observe peak memory, responsiveness, final edge count, and the import report.

**Direction:** bound temporary link retention during parsing at the remaining edge budget, avoid the full token-plus-pair duplication where practical, and report skipped links accurately.

## Claude task

1. Reproduce each finding against the reviewed source branch before changing code. Preserve valid special node IDs.
2. Make focused fixes and add regression tests for each confirmed case. Cover importer behavior, Network layout/selection, map-file restore, and input/resource limits.
3. Keep the product as one self-contained offline `index.html`; update generated artifacts with the repository build if source changes require it. Do not weaken existing tests or add network access.
4. Run the focused Node tests and relevant browser checks under `AGENTS.md`; report exact commands, browser versions, results, remaining limits, and changed files.

No direct script-execution path was confirmed in the reviewed import/export sinks. The current checkout includes CSV formula guarding; these findings concern ID handling, untrusted saved geometry, and resource exhaustion.
