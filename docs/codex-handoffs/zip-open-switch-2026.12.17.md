Copyright (c) 2026 LFC Foundry. MIT License.

# CODEX notes: Netflow Map uses zip-open 1.22.0 (2026-12-17)

Requested by the owner: "why aren't the apps using the modules built for them?" Card "Both apps switch", 6:25 PM Detroit.

## What changed
- Gone: `src/unpack.js` (NFMUnpack). Added: `vendor/zip-open.js` (exact copy, never edit; update it by copying a newer JS-modules release), `src/zip-start.js` (NFMZip.ready() / get()).
- `tools/build.mjs`: zip-open is packed into `@@ZIPSRC@@` (`#nfm-zip-src` in `src/index.template.html`), not run inline.
- `src/app/10-data.js` `readArchive`: `NFMZip.ready().then(Z => Z.expandBlob(file, name))`.
- Tests/tools now use `require('../vendor/zip-open.js')` (Node) or `ZipOpen` / `NFMZip` (page). `test/fnmap.json` lost its stale unpack entry (the hand map is used until `node tools/fnmap.js` is rerun).

## Why packed and late
Run inline, the module added about 8 ms (7%) to Chromium page start-up. Packed text started at idle costs nothing at load, and a zip opened right after load still opens 1.9x faster than before (272 to 144 ms).

## Not done on purpose
- `.gz` opening (the module supports it) is not offered in the Data tab: it would be a new feature.
- The module's `.tar` note and helper threads are the module's own.

Numbers: /mnt/project-files/changelogs-full/netflow-map/ and `docs/CHANGELOG-DEV.md`. Harness: `bench/zip-open-switch/`.
