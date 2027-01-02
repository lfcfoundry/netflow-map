// Builds the one-file app: node tools/build.mjs  ->  index.html
// Copyright (c) 2026 LFC Foundry. MIT License.
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { deflateRawSync } from 'node:zlib';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const args = new Set(process.argv.slice(2));
/* Smaller file by default (esbuild minify, top-level names kept so the page and the helper share the same globals).
   node tools/build.mjs --dev  keeps the readable text.   node tools/build.mjs --pack  also writes index.fast.html (self-unpacking, deflate, opens fastest) and index.packed.html (LZMA, the smallest file) for local copies; add --tune for the smallest. */
let esb = null;
if (!args.has('--dev')) {
  for (const where of [root, process.env.NFM_ESBUILD_FROM, '/opt/npm-tools'].filter(Boolean)) { try { esb = createRequire(join(where, 'x.js'))('esbuild'); break; } catch (e) { /* try the next place */ } }
  if (!esb) console.warn('esbuild not found: building the readable (larger) file. Set NFM_ESBUILD_FROM to a folder that has node_modules/esbuild.');
}
/* charset 'ascii' escapes strings, templates and names; esbuild leaves regular expressions as written, so what is left above U+00FF (only in
   regular expressions and comments then) is written as \uXXXX, one per UTF-16 unit, which means the same in a regular expression with or without the u flag. */
const hiEsc = (s) => s.replace(/[^\x00-\xff]/g, (c) => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'));
const jsMin = (code, name) => esb ? hiEsc(esb.transformSync(code, { minify: true, target: 'es2020', legalComments: 'inline', sourcefile: name, charset: 'ascii' }).code) : code;
const cssMin = (code) => esb ? esb.transformSync(code, { loader: 'css', minify: true, legalComments: 'inline', charset: 'ascii' }).code : code;
const rd = (p) => readFileSync(join(root, p), 'utf8');
const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date());
const g = (t) => parts.find((p) => p.type === t).value;
const version = process.env.NFM_VERSION || `${g('year')}.${g('month')}.${g('day')}.${g('hour')}${g('minute')}`;
const order = ['vendor/field-report.js', 'src/field-report-start.js', 'vendor/env-probes.js', 'vendor/back-close.js', 'vendor/tab-guard.js', 'src/importers.js', 'src/link-cols.js', 'src/undo.js', 'src/pack.js', 'src/pack-shapes.js', 'vendor/memory-compression.js', 'src/zip-start.js', 'src/layout-park.js', 'src/steer.js', 'vendor/netflow-scene.js', 'src/scene-alias.js', 'vendor/netflow-hierarchy.js', 'vendor/netflow-circular.js', 'src/charts.js', 'vendor/netflow-plot.js', 'vendor/netflow-sankey.js', 'src/look.js', 'src/gifkey.js', 'src/gif.js', 'src/gifx.js', 'src/gif-worker.js', 'src/video.js', 'src/render.js', 'src/probe.js', 'src/layoutstore.js', 'src/engine-client.js', 'src/gpustress.js', 'src/tune.js', 'src/examples.js'];
const clean = (s) => s.replace(/if \(typeof module !== 'undefined' && module\.exports\) module\.exports = \w+;\n?/g, '');
const bad = (name, s) => { if (/<\/script|<!--/i.test(s)) throw new Error(name + ' contains a sequence that would break the page'); };
const engine = jsMin(['src/link-cols.js', 'src/columns.js', 'src/importers.js', 'src/pack.js', 'src/pack-shapes.js', 'vendor/graph-walk.js', 'vendor/netflow-sankey.js', 'vendor/netflow-layers.js', 'vendor/netflow-hierarchy.js', 'vendor/netflow-circular.js', 'src/charts.js', 'src/engine.js', 'src/sim.js', 'src/check.js', 'src/steer.js'].map((p) => clean(rd(p))).join('\n'), 'engine'); bad('engine bundle', engine);
const appParts = readdirSync(join(root, 'src/app')).filter((f) => f.endsWith('.js')).sort().map((f) => 'src/app/' + f);
const appText = "/* ---- Netflow Map app (src/app/*.js, one function) ---- */\n(function () {\n'use strict';\n" + appParts.map((p) => { const s = rd(p); bad(p, s); return `/* ---- ${p} ---- */\n` + s; }).join('\n') + '\n})();';
/* The page allows no eval (only 'wasm-unsafe-eval'). memory-compression 2.0.2 and later skip their `new Function` probe, and so logs no blocked-eval error, when this switch is set before the file loads. */
const noEval = (p, s) => p === 'vendor/memory-compression.js' ? "self.MEMORY_COMPRESSION_NO_EVAL = true;\n" + s : s;
/* field-report's header comment shows a script tag as an example, which cannot sit inside the page; the vendored file stays an exact copy and only the built page drops that comment. */
const trimDoc = (p, s) => p === 'vendor/field-report.js' ? s.replace(/^\/\*![\s\S]*?\*\//, '') : s;
const scripts = jsMin(order.map((p) => { const s = trimDoc(p, clean(rd(p))); bad(p, s); return `/* ---- ${p} ---- */\n` + noEval(p, s); }).join('\n') + '\n' + appText, 'app'); bad('app bundle', scripts);
/* the map-file module is kept as text and started the first time a map file is saved or opened, so it costs the page nothing at start-up */
const lfcSrc = deflateRawSync(Buffer.from(clean(rd('vendor/lfc-pack.js')), 'utf8'), { level: 9 }).toString('base64'); bad('lfc-pack', lfcSrc);   /* deflate, then base64: a third of the size to read at start-up; unpacked with DecompressionStream on first use */
const zipSrc = deflateRawSync(Buffer.from(clean(rd('vendor/zip-open.js')), 'utf8'), { level: 9 }).toString('base64'); bad('zip-open', zipSrc);   /* same way as lfc-pack: packed text, run at the first quiet moment or the first zip (src/zip-start.js) */
const drawSrc = jsMin(['src/steer.js', 'vendor/netflow-scene.js', 'src/scene-alias.js', 'vendor/netflow-hierarchy.js', 'vendor/netflow-circular.js', 'src/charts.js', 'src/look.js', 'src/render.js', 'src/draw-worker.js'].map((p) => clean(rd(p))).join('\n'), 'draw-worker'); bad('draw worker', drawSrc);
const gifSrc = jsMin(['src/gif.js', 'src/gifx.js', 'src/gifgl.js', 'src/gif-worker.js'].map((p) => clean(rd(p))).join('\n'), 'gif-worker'); bad('gif worker', gifSrc);
/* the Alike tab's engine and its word lists: packed text, unpacked the first time the tab is opened */
const alikeSrc = deflateRawSync(Buffer.from(jsMin(['vendor/lfc-similar.js', 'src/alike.js', 'src/alike-worker.js'].map((p) => rd(p)).join('\n'), 'alike'), 'utf8'), { level: 9 }).toString('base64');
const wordTab = readFileSync(join(root, 'vendor/word-lists/tables.json')), wordLen = Buffer.alloc(4); wordLen.writeUInt32LE(wordTab.length);
const wordSrc = deflateRawSync(Buffer.concat([wordLen, wordTab, readFileSync(join(root, 'vendor/word-lists/vec.bin'))]), { level: 9 }).toString('base64');
const voteSrc = deflateRawSync(Buffer.from(JSON.stringify(['senate-votes-2019-2026', 'house-votes-2019-2026', 'senate-votes-2015-2018', 'house-votes-2015-2018', 'senate-votes-1965-2026', 'countries-1990-2024', 'seattle-bikes-2013', 'world-families-1963-2023'].map((k) => JSON.parse(rd('src/examples/' + k + '.json'))))), { level: 9 }).toString('base64');
const wordLic = ['wordnet', 'potion-base-8M'].map((k) => rd('vendor/word-lists/LICENSE-' + k + '.txt').trim()).join('\n\n'); bad('word list licenses', wordLic);
const css = cssMin(rd('src/app.css')); bad('app.css', css);
let html = rd('src/index.template.html');
const fill = (k, v) => { html = html.split(k).join(v); };
// order matters: the big pieces go in last so their text is never searched for placeholders
html = html.replace('@@CSS@@', () => css).replace('@@GIFSRC@@', () => gifSrc).replace('@@DRAWSRC@@', () => drawSrc).replace('@@LFCSRC@@', () => lfcSrc).replace('@@ZIPSRC@@', () => zipSrc).replace('@@ALIKESRC@@', () => alikeSrc).replace('@@VOTESRC@@', () => voteSrc).replace('@@WORDSRC@@', () => wordSrc).replace('@@WORDSLICENSE@@', () => wordLic).replace('@@ENGINE@@', () => engine).replace('@@SCRIPTS@@', () => scripts);
fill('@@VERSION@@', version);
/* Latin-1 only: one character above U+00FF anywhere in the page (an arrow, a dash, an emoji) makes browsers keep the whole page's text, and
   every script in it, at 2 bytes a character. esbuild writes such characters as escapes (charset: 'ascii'), which mean exactly the same
   character, so the program and the look are the same. Chromium, round 33 (2026.10.31): renderer memory 34.4 to 31.3 MB, load 160 to 133 ms.
   The readable build (no esbuild) keeps them and only warns; markup outside scripts and styles must use &#x...; references. */
{ const hi = html.match(/[^\x00-\xff]/g);
  if (hi) { const msg = hi.length + ' characters above U+00FF in index.html (' + Array.from(new Set(hi)).slice(0, 12).map((c) => 'U+' + c.codePointAt(0).toString(16).toUpperCase()).join(' ') + '): the page text would be kept at 2 bytes a character';
    if (esb) throw new Error(msg); console.warn('readable build: ' + msg); } }
writeFileSync(join(root, 'index.html'), html);
writeFileSync(join(root, 'docs', 'play', 'index.html'), html);   /* the GitHub Pages play page always serves the latest build (test/play-page.test.js) */
if (args.has('--pack')) {
  /* Local (non-git) downloads: our own lzma-pack makes a self-unpacking page (LZMA, hash-checked). It lives in the JS-modules repo. */
  const packers = [process.env.NFM_LZMA_PACK, join(root, '..', 'js-modules/tools/lzma-pack/pack.py')].filter(Boolean);
  const pack = packers.find((p) => { try { readFileSync(p); return true; } catch (e) { return false; } });
  if (!pack) console.warn('lzma-pack not found: clone lfcfoundry/JS-modules next to this folder or set NFM_LZMA_PACK to its tools/lzma-pack/pack.py');
  else {
    const env = Object.assign({}, process.env); if (!env.ESBUILD) { try { const q = createRequire(join('/opt/npm-tools', 'x.js')).resolve('esbuild/package.json'); env.ESBUILD = join(dirname(q), '..', '.bin', 'esbuild'); } catch (e) { /* pack.py will look on the PATH */ } }
    const out = join(root, 'index.packed.html');
    try { process.stdout.write(execFileSync('python3', [pack, join(root, 'index.html'), out, '--title', 'Netflow Map', ...(args.has('--tune') ? ['--tune'] : [])], { env }).toString()); } catch (e) { console.warn('lzma-pack failed: ' + String(e.stderr || e.message).slice(0, 300)); }
  }
  /* The fast-opening copy (the default one to hand out): deflate, opened by the browser's own unpacker in a few milliseconds; the LZMA copy above is the smallest file. */
  try { process.stdout.write(execFileSync('python3', [join(root, 'tools', 'fast-pack.py'), join(root, 'index.html'), join(root, 'index.fast.html'), 'Netflow Map']).toString()); } catch (e) { console.warn('fast-pack failed: ' + String(e.stderr || e.message).slice(0, 300)); }
}
console.log(`built index.html ${(html.length / 1024).toFixed(0)} KB, version ${version}`);
